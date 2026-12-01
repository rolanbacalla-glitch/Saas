"""Unit tests for FastAPI endpoints, Celery worker pipeline, and media service stubs."""

from __future__ import annotations

import subprocess
import sys
import time
import types
from pathlib import Path
from unittest.mock import MagicMock

import pytest
from fastapi.testclient import TestClient

from app.config import get_settings
from app.db import get_repository
from app.main import app
from app.services.media import (
    MediaServiceError,
    R2StorageClient,
    RunwayClient,
    SunoClient,
    detect_beat_timestamps,
    mux_audio_video,
)
from app.worker import run_generation_job


@pytest.fixture(autouse=True)
def reset_state(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Reset the in-memory repository and isolate temporary media outputs per test."""
    monkeypatch.setenv("DATABASE_URL", "")
    monkeypatch.setenv("SUNO_API_KEY", "")
    monkeypatch.setenv("RUNWAY_API_KEY", "")
    monkeypatch.setenv("R2_ENDPOINT", "")
    monkeypatch.setenv("R2_ACCESS_KEY", "")
    monkeypatch.setenv("R2_SECRET_KEY", "")
    monkeypatch.setenv("MEDIA_WORK_DIR", str(tmp_path / "media"))
    get_settings.cache_clear()
    get_repository().reset_in_memory()
    if "app.agents.graph" in sys.modules:
        setattr(sys.modules["app.agents.graph"], "_DEFAULT_STORE", None)


@pytest.fixture()
def client() -> TestClient:
    """Return a FastAPI TestClient bound to the application."""
    return TestClient(app)


def test_health_endpoint_responds_fast(client: TestClient) -> None:
    """GET /health returns readiness details promptly without hanging."""
    start = time.monotonic()
    response = client.get("/health")
    elapsed = time.monotonic() - start

    assert response.status_code == 200
    assert elapsed < 2.0
    body = response.json()
    assert body["status"] == "ok"
    assert body["database"] == "memory_fallback"
    assert "redis" in body


def test_generate_project_queues_job_and_enqueues_celery(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """POST /api/v1/projects/generate creates a queued job and dispatches Celery task."""
    enqueued_ids: list[str] = []
    monkeypatch.setattr(
        "app.main.enqueue_generation_job",
        lambda job_id: enqueued_ids.append(job_id) or True,
    )

    response = client.post(
        "/api/v1/projects/generate",
        json={
            "prompt": "Rain-drenched neon skyline at dusk with analogue synths",
            "aspect_ratio": "16:9",
            "user_id": "00000000-0000-0000-0000-000000000001",
        },
    )

    assert response.status_code == 202
    payload = response.json()
    assert payload["status"] == "queued"
    assert payload["job_id"]
    assert enqueued_ids == [payload["job_id"]]

    status_response = client.get(f"/api/v1/jobs/{payload['job_id']}")
    assert status_response.status_code == 200
    job = status_response.json()
    assert job["job_id"] == payload["job_id"]
    assert job["status"] == "queued"
    assert job["prompt"] == "Rain-drenched neon skyline at dusk with analogue synths"
    assert job["aspect_ratio"] == "16:9"
    for expected_key in (
        "audio_url",
        "video_url",
        "final_video_url",
        "production_brief",
        "scene_prompts",
        "error_message",
        "created_at",
        "updated_at",
    ):
        assert expected_key in job


def test_generate_project_validates_payload(client: TestClient) -> None:
    """POST /api/v1/projects/generate rejects invalid aspect ratios and blank prompts."""
    bad_ratio = client.post(
        "/api/v1/projects/generate",
        json={"prompt": "Synthwave cityscape", "aspect_ratio": "4:3"},
    )
    assert bad_ratio.status_code == 422

    blank_prompt = client.post(
        "/api/v1/projects/generate",
        json={"prompt": "   ", "aspect_ratio": "9:16"},
    )
    assert blank_prompt.status_code == 422


def test_get_job_not_found_returns_404(client: TestClient) -> None:
    """GET /api/v1/jobs/{job_id} returns 404 when the job does not exist."""
    response = client.get("/api/v1/jobs/non-existent-job-id")
    assert response.status_code == 404


def test_feedback_approve_and_regenerate_flows(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """POST /api/v1/jobs/{job_id}/feedback updates memory and queues regeneration when requested."""
    enqueued: list[str] = []
    monkeypatch.setattr(
        "app.main.enqueue_generation_job",
        lambda job_id: enqueued.append(job_id) or True,
    )

    create_resp = client.post(
        "/api/v1/projects/generate",
        json={"prompt": "Midnight coastal highway", "aspect_ratio": "9:16"},
    )
    job_id = create_resp.json()["job_id"]

    approve_resp = client.post(
        f"/api/v1/jobs/{job_id}/feedback",
        json={
            "action": "approve",
            "feedback_text": "Love synthwave and warm amber",
        },
    )
    assert approve_resp.status_code == 200
    approve_data = approve_resp.json()
    assert approve_data["job_id"] == job_id
    assert approve_data["action"] == "approve"
    assert approve_data["memory_updated"] is True
    assert any(
        "synthwave" in style.lower()
        for style in approve_data["updated_preferences"]["liked_styles"]
    )
    assert approve_data["new_job_id"] is None

    regen_resp = client.post(
        f"/api/v1/jobs/{job_id}/feedback",
        json={
            "action": "regenerate",
            "scene_index": 1,
            "feedback_text": "Avoid harsh strobes",
        },
    )
    assert regen_resp.status_code == 200
    regen_data = regen_resp.json()
    assert regen_data["action"] == "regenerate"
    assert regen_data["memory_updated"] is True
    assert any(
        "harsh strobes" in item.lower()
        for item in regen_data["updated_preferences"]["disliked_elements"]
    )
    assert regen_data["new_job_id"] is not None
    assert regen_data["new_job_id"] in enqueued


def test_feedback_uses_agents_graph_when_available(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Feedback endpoint delegates to app.agents.graph.run_feedback_memory_update when present."""
    monkeypatch.setattr("app.main.enqueue_generation_job", lambda job_id: True)

    fake_agents_pkg = types.ModuleType("app.agents")
    fake_graph_mod = types.ModuleType("app.agents.graph")
    captured_calls: list[dict[str, object]] = []

    def fake_run_feedback_memory_update(
        user_id: str,
        job_id: str,
        action: str,
        feedback_text: str | None = None,
        scene_index: int | None = None,
        memory_store: object = None,
    ) -> dict[str, object]:
        captured_calls.append(
            {
                "user_id": user_id,
                "job_id": job_id,
                "action": action,
                "feedback_text": feedback_text,
                "scene_index": scene_index,
            }
        )
        return {
            "memory_updated": True,
            "updated_preferences": {
                "liked_styles": ["analogue tape warmth"],
                "disliked_elements": ["rapid zoom"],
                "preferred_bpm_range": [100, 120],
                "preferred_colour_palette": ["cobalt blue"],
                "character_seeds": {"protagonist": "seed-aurora-42"},
            },
        }

    fake_graph_mod.run_feedback_memory_update = fake_run_feedback_memory_update  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "app.agents", fake_agents_pkg)
    monkeypatch.setitem(sys.modules, "app.agents.graph", fake_graph_mod)

    create_resp = client.post(
        "/api/v1/projects/generate",
        json={"prompt": "Desert observatory under starlight", "aspect_ratio": "16:9"},
    )
    job_id = create_resp.json()["job_id"]

    feedback_resp = client.post(
        f"/api/v1/jobs/{job_id}/feedback",
        json={"action": "approve", "feedback_text": "Loved the pacing"},
    )
    assert feedback_resp.status_code == 200
    body = feedback_resp.json()
    assert body["memory_updated"] is True
    assert body["updated_preferences"]["liked_styles"] == ["analogue tape warmth"]
    assert len(captured_calls) == 1
    assert captured_calls[0]["job_id"] == job_id


def test_get_user_memory_returns_preferences_and_logs(client: TestClient) -> None:
    """GET /api/v1/users/{user_id}/memory returns preferences and recent logs."""
    user_id = "00000000-0000-0000-0000-000000000001"
    response = client.get(f"/api/v1/users/{user_id}/memory")

    assert response.status_code == 200
    body = response.json()
    assert body["user_id"] == user_id
    assert isinstance(body["preferences"], dict)
    assert "liked_styles" in body["preferences"]
    assert "preferred_colour_palette" in body["preferences"]
    assert isinstance(body["recent_logs"], list)
    assert len(body["recent_logs"]) >= 1


def test_suno_runway_and_beat_detection_stubs(tmp_path: Path) -> None:
    """Suno, Runway, and beat detection stubs generate valid outputs offline."""
    suno = SunoClient(api_key="")
    audio_result = suno.generate_audio(
        style_tags="ambient synthwave, 120 bpm",
        lyrics="[Intro]\nNeon glow",
        bpm=120,
        duration_seconds=2.5,
        output_dir=tmp_path,
    )
    assert audio_result.is_stub is True
    assert audio_result.audio_path.exists()
    assert audio_result.audio_path.stat().st_size > 100

    beats = detect_beat_timestamps(audio_result.audio_path, fallback_bpm=120)
    assert len(beats.beat_timestamps) >= 2
    assert beats.beat_timestamps == sorted(beats.beat_timestamps)

    runway = RunwayClient(api_key="")
    video_result = runway.generate_video(
        scene_prompts=[{"formatted_prompt": "Neon alleyway in rain"}],
        aspect_ratio="16:9",
        beat_timestamps=beats.beat_timestamps,
        duration_seconds=2.0,
        output_dir=tmp_path,
    )
    assert video_result.is_stub is True
    assert video_result.video_path.exists()
    assert video_result.video_path.stat().st_size > 0


def test_mux_audio_video_invokes_ffmpeg_and_handles_errors(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """mux_audio_video passes expected ffmpeg args and raises MediaServiceError on failure."""
    video = tmp_path / "in.mp4"
    audio = tmp_path / "in.wav"
    output = tmp_path / "out.mp4"
    video.write_bytes(b"video")
    audio.write_bytes(b"audio")

    recorded_cmds: list[list[str]] = []

    def fake_run_ok(cmd: list[str], **kwargs: object) -> subprocess.CompletedProcess[str]:
        recorded_cmds.append(cmd)
        return subprocess.CompletedProcess(args=cmd, returncode=0, stdout="", stderr="")

    monkeypatch.setattr("app.services.media.subprocess.run", fake_run_ok)
    result = mux_audio_video(video, audio, output)
    assert result == output
    assert recorded_cmds[0][0] == "ffmpeg"
    assert str(video) in recorded_cmds[0]
    assert str(audio) in recorded_cmds[0]
    assert str(output) in recorded_cmds[0]

    def fake_run_fail(cmd: list[str], **kwargs: object) -> subprocess.CompletedProcess[str]:
        return subprocess.CompletedProcess(args=cmd, returncode=1, stdout="", stderr="mux error")

    monkeypatch.setattr("app.services.media.subprocess.run", fake_run_fail)
    with pytest.raises(MediaServiceError, match="ffmpeg muxing failed"):
        mux_audio_video(video, audio, output)


def test_r2_storage_client_stub_and_boto3_modes(tmp_path: Path) -> None:
    """R2StorageClient supports both offline stub URLs and boto3 S3 upload/presign calls."""
    sample_file = tmp_path / "clip.mp4"
    sample_file.write_bytes(b"mp4bytes")

    stub_client = R2StorageClient(endpoint_url="", access_key="", secret_key="", bucket_name="studio-media")
    assert stub_client.is_configured is False
    stub_url = stub_client.upload_and_presign(sample_file, "jobs/1/clip.mp4", content_type="video/mp4")
    assert stub_url.startswith("https://r2-stub.local/studio-media/jobs/1/clip.mp4")

    mock_s3 = MagicMock()
    mock_s3.generate_presigned_url.return_value = "https://r2.example.com/signed-clip.mp4"
    live_client = R2StorageClient(
        endpoint_url="https://account.r2.cloudflarestorage.com",
        access_key="key",
        secret_key="secret",
        bucket_name="studio-media",
        s3_client=mock_s3,
    )
    assert live_client.is_configured is True
    signed_url = live_client.upload_and_presign(sample_file, "jobs/1/clip.mp4", content_type="video/mp4")
    assert signed_url == "https://r2.example.com/signed-clip.mp4"
    mock_s3.upload_file.assert_called_once()
    mock_s3.generate_presigned_url.assert_called_once()


def test_worker_pipeline_completes_job_offline(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """run_generation_job transitions a queued job to completed with media URLs."""

    def fake_mux(video_path: Path, audio_path: Path, output_path: Path) -> Path:
        out = Path(output_path)
        out.write_bytes(b"muxed-mp4")
        return out

    monkeypatch.setattr("app.worker.mux_audio_video", fake_mux)

    repo = get_repository()
    job = repo.create_job(prompt="Tokyo rain reflections at midnight", aspect_ratio="16:9")

    completed = run_generation_job(job["job_id"])
    assert completed["status"] == "completed"
    assert completed["audio_url"]
    assert completed["video_url"]
    assert completed["final_video_url"]
    assert isinstance(completed["production_brief"], dict)
    assert isinstance(completed["scene_prompts"], list)
    assert completed["error_message"] is None


def test_openrouter_video_client_stub_and_async_polling(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """OpenRouterVideoClient falls back to stub when unconfigured and polls async jobs when configured."""
    from app.services.media import OpenRouterVideoClient

    stub_client = OpenRouterVideoClient(api_key="")
    stub_result = stub_client.generate_video(
        scene_prompts=[{"formatted_prompt": "Neon skyline"}],
        aspect_ratio="16:9",
        output_dir=tmp_path,
    )
    assert stub_result.is_stub is True
    assert stub_result.video_path.exists()

    class FakeResp:
        def __init__(self, json_data: dict | None = None, content: bytes = b"") -> None:
            self._json = json_data or {}
            self.content = content

        def raise_for_status(self) -> None:
            return None

        def json(self) -> dict:
            return self._json

    class FakeHttpxClient:
        def __init__(self, *args: object, **kwargs: object) -> None:
            pass

        def __enter__(self) -> "FakeHttpxClient":
            return self

        def __exit__(self, *args: object) -> None:
            return None

        def post(self, url: str, **kwargs: object) -> FakeResp:
            return FakeResp({"id": "vid_123", "polling_url": "https://openrouter.ai/api/v1/videos/vid_123"})

        def get(self, url: str, **kwargs: object) -> FakeResp:
            if "videos/vid_123" in url:
                return FakeResp({"status": "completed", "output": [{"url": "https://cdn.example/out.mp4"}]})
            return FakeResp(content=b"fake-mp4-bytes")

    monkeypatch.setattr("app.services.media.httpx.Client", FakeHttpxClient)
    monkeypatch.setattr("app.services.media.time.sleep", lambda _: None)

    live_client = OpenRouterVideoClient(api_key="sk-or-v1-test")
    live_result = live_client.generate_video(
        scene_prompts=[{"formatted_prompt": "Neon skyline"}],
        aspect_ratio="9:16",
        output_dir=tmp_path,
    )
    assert live_result.is_stub is False
    assert live_result.provider_task_id == "vid_123"
    assert live_result.video_path.read_bytes() == b"fake-mp4-bytes"


def test_suno_client_async_polling(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """SunoClient polls record-info when Suno returns a taskId without an immediate audio_url."""
    from app.services.media import SunoClient

    class FakeResp:
        def __init__(self, json_data: dict | None = None, content: bytes = b"") -> None:
            self._json = json_data or {}
            self.content = content

        def raise_for_status(self) -> None:
            return None

        def json(self) -> dict:
            return self._json

    class FakeHttpxClient:
        def __init__(self, *args: object, **kwargs: object) -> None:
            pass

        def __enter__(self) -> "FakeHttpxClient":
            return self

        def __exit__(self, *args: object) -> None:
            return None

        def post(self, url: str, **kwargs: object) -> FakeResp:
            return FakeResp({"data": {"taskId": "suno_task_99"}})

        def get(self, url: str, **kwargs: object) -> FakeResp:
            if "record-info" in url:
                return FakeResp(
                    {
                        "data": {
                            "status": "SUCCESS",
                            "response": {"sunoData": [{"audioUrl": "https://cdn.example/track.wav"}]},
                        }
                    }
                )
            return FakeResp(content=b"fake-wav-bytes")

    monkeypatch.setattr("app.services.media.httpx.Client", FakeHttpxClient)
    monkeypatch.setattr("app.services.media.time.sleep", lambda _: None)

    client = SunoClient(api_key="suno-live-key")
    result = client.generate_audio(
        style_tags="synthwave, 118 bpm",
        lyrics="[Intro]\nPulse",
        output_dir=tmp_path,
    )
    assert result.is_stub is False
    assert result.provider_task_id == "suno_task_99"
    assert result.audio_path.read_bytes() == b"fake-wav-bytes"
