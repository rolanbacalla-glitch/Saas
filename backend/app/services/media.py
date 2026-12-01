"""Modular media generation, audio analysis, ffmpeg muxing, and Cloudflare R2 storage services."""

from __future__ import annotations

import logging
import math
import shutil
import struct
import subprocess
import time
import uuid
import wave
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Optional

import httpx

from app.config import get_settings

logger = logging.getLogger(__name__)

_PLACEHOLDER_KEYS = {
    "",
    "your_suno_api_key",
    "your_runway_api_key",
    "your_openrouter_api_key",
    "your_r2_access_key",
    "your_r2_secret_key",
    "your_r2_endpoint",
    "changeme",
    "placeholder",
}


class MediaServiceError(RuntimeError):
    """Raised when a media generation, muxing, or object storage operation fails."""


def _is_configured(value: Optional[str]) -> bool:
    """Return True when a credential or endpoint string is non-empty and not a placeholder."""
    if not value:
        return False
    return value.strip().lower() not in _PLACEHOLDER_KEYS


def _ensure_dir(path: Optional[Path]) -> Path:
    """Resolve and create the working directory for intermediate media artefacts."""
    if path is None:
        settings = get_settings()
        target = Path(settings.media_work_dir)
    else:
        target = Path(path)
    target.mkdir(parents=True, exist_ok=True)
    return target


def _write_synthetic_wav(
    output_path: Path,
    duration_seconds: float = 4.0,
    bpm: int = 120,
    sample_rate: int = 22050,
) -> Path:
    """Write a deterministic rhythmic WAV file so offline beat detection and muxing have valid audio."""
    total_frames = max(1, int(duration_seconds * sample_rate))
    beat_interval = 60.0 / max(40, bpm)

    with wave.open(str(output_path), "wb") as wav_file:
        wav_file.setnchannels(1)
        wav_file.setsampwidth(2)
        wav_file.setframerate(sample_rate)

        frames = bytearray()
        for idx in range(total_frames):
            t = idx / sample_rate
            beat_phase = (t % beat_interval) / beat_interval
            # Accent the start of each beat so librosa onset/beat tracking sees clear transients.
            envelope = 0.8 if beat_phase < 0.12 else 0.15
            sample = math.sin(2.0 * math.pi * 220.0 * t) * envelope
            pcm_value = max(-32767, min(32767, int(sample * 16000)))
            frames.extend(struct.pack("<h", pcm_value))
        wav_file.writeframes(bytes(frames))

    return output_path


@dataclass(slots=True)
class AudioGenerationResult:
    """Result returned by SunoClient audio generation."""

    audio_path: Path
    duration_seconds: float
    provider_task_id: str
    is_stub: bool
    metadata: dict[str, Any] = field(default_factory=dict)


@dataclass(slots=True)
class VideoGenerationResult:
    """Result returned by RunwayClient video generation."""

    video_path: Path
    aspect_ratio: str
    duration_seconds: float
    provider_task_id: str
    is_stub: bool
    metadata: dict[str, Any] = field(default_factory=dict)


@dataclass(slots=True)
class BeatAnalysisResult:
    """Detected tempo and beat timestamps from an audio track."""

    tempo_bpm: float
    beat_timestamps: list[float]
    method: str


class SunoClient:
    """Client wrapper for Suno music generation with deterministic offline stub fallback."""

    def __init__(
        self,
        api_key: Optional[str] = None,
        base_url: Optional[str] = None,
        timeout_seconds: float = 30.0,
    ) -> None:
        settings = get_settings()
        self.api_key = api_key if api_key is not None else settings.suno_api_key
        self.base_url = (base_url or settings.suno_api_base_url).rstrip("/")
        self.timeout_seconds = timeout_seconds

    def generate_audio(
        self,
        style_tags: str,
        lyrics: str,
        title: str = "Studio Track",
        bpm: int = 116,
        duration_seconds: float = 4.0,
        output_dir: Optional[Path] = None,
    ) -> AudioGenerationResult:
        """Generate an audio track via Suno API or produce a local synthetic WAV in stub mode."""
        work_dir = _ensure_dir(output_dir)
        audio_path = work_dir / f"suno_{uuid.uuid4().hex[:12]}.wav"

        if not _is_configured(self.api_key):
            logger.info("Suno API key not configured; using deterministic local audio stub.")
            _write_synthetic_wav(audio_path, duration_seconds=duration_seconds, bpm=bpm)
            return AudioGenerationResult(
                audio_path=audio_path,
                duration_seconds=duration_seconds,
                provider_task_id=f"suno-stub-{uuid.uuid4().hex[:8]}",
                is_stub=True,
                metadata={"style_tags": style_tags, "title": title, "bpm": bpm},
            )

        payload = {
            "prompt": lyrics,
            "tags": style_tags[:120],
            "title": title,
            "make_instrumental": False,
        }
        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
        }

        try:
            with httpx.Client(timeout=self.timeout_seconds) as client:
                response = client.post(
                    f"{self.base_url}/generate",
                    json=payload,
                    headers=headers,
                )
                response.raise_for_status()
                data = response.json()
        except httpx.HTTPError as exc:
            raise MediaServiceError(f"Suno audio generation request failed: {exc}") from exc

        audio_url = data.get("audio_url") or data.get("data", {}).get("audio_url")
        task_id = str(
            data.get("id")
            or data.get("task_id")
            or data.get("taskId")
            or (data.get("data") or {}).get("taskId")
            or uuid.uuid4().hex[:12]
        )
        if not audio_url and (data.get("taskId") or (data.get("data") or {}).get("taskId") or data.get("id")):
            settings = get_settings()
            for _ in range(max(1, settings.suno_max_poll_attempts)):
                time.sleep(max(0.0, settings.suno_poll_interval_seconds))
                try:
                    with httpx.Client(timeout=self.timeout_seconds) as client:
                        poll_resp = client.get(
                            f"{self.base_url}/generate/record-info",
                            params={"taskId": task_id},
                            headers=headers,
                        )
                        poll_resp.raise_for_status()
                        poll_data = poll_resp.json()
                except httpx.HTTPError as exc:
                    raise MediaServiceError(f"Suno audio polling failed: {exc}") from exc

                inner = poll_data.get("data") or poll_data
                status_val = str(inner.get("status") or "").upper()
                suno_items = (inner.get("response") or {}).get("sunoData") or []
                if suno_items and isinstance(suno_items, list):
                    audio_url = suno_items[0].get("audioUrl") or suno_items[0].get("audio_url")
                audio_url = audio_url or inner.get("audio_url") or inner.get("audioUrl")
                if audio_url:
                    break
                if status_val in {"FAILED", "GENERATE_AUDIO_FAILED", "SENSITIVE_WORD_ERROR"}:
                    raise MediaServiceError(f"Suno audio generation failed with status {status_val}.")

        if audio_url:
            try:
                with httpx.Client(timeout=self.timeout_seconds) as client:
                    download = client.get(audio_url)
                    download.raise_for_status()
                    audio_path.write_bytes(download.content)
            except httpx.HTTPError as exc:
                raise MediaServiceError(f"Failed to download Suno audio asset: {exc}") from exc
        else:
            _write_synthetic_wav(audio_path, duration_seconds=duration_seconds, bpm=bpm)

        return AudioGenerationResult(
            audio_path=audio_path,
            duration_seconds=duration_seconds,
            provider_task_id=task_id,
            is_stub=False,
            metadata={"style_tags": style_tags, "title": title, "provider_response": data},
        )


class RunwayClient:
    """Client wrapper for Runway image-to-video generation with deterministic offline stub fallback."""

    def __init__(
        self,
        api_key: Optional[str] = None,
        base_url: Optional[str] = None,
        timeout_seconds: float = 30.0,
    ) -> None:
        settings = get_settings()
        self.api_key = api_key if api_key is not None else settings.runway_api_key
        self.base_url = (base_url or settings.runway_api_base_url).rstrip("/")
        self.timeout_seconds = timeout_seconds

    def generate_video(
        self,
        scene_prompts: list[dict[str, Any]],
        aspect_ratio: str = "16:9",
        beat_timestamps: Optional[list[float]] = None,
        duration_seconds: float = 4.0,
        output_dir: Optional[Path] = None,
    ) -> VideoGenerationResult:
        """Generate a video clip via Runway API or create a deterministic local MP4 stub."""
        work_dir = _ensure_dir(output_dir)
        video_path = work_dir / f"runway_{uuid.uuid4().hex[:12]}.mp4"
        ratio_param = "1280:720" if aspect_ratio == "16:9" else "720:1280"
        combined_prompt = " | ".join(
            str(scene.get("formatted_prompt") or scene.get("prompt") or scene.get("subject_and_action") or "")
            for scene in scene_prompts
        ).strip() or "Cinematic atmospheric music video sequence"

        if not _is_configured(self.api_key):
            logger.info("Runway API key not configured; using deterministic local video stub.")
            self._write_stub_video(video_path, aspect_ratio=aspect_ratio, duration_seconds=duration_seconds)
            return VideoGenerationResult(
                video_path=video_path,
                aspect_ratio=aspect_ratio,
                duration_seconds=duration_seconds,
                provider_task_id=f"runway-stub-{uuid.uuid4().hex[:8]}",
                is_stub=True,
                metadata={
                    "scene_count": len(scene_prompts),
                    "beat_count": len(beat_timestamps or []),
                },
            )

        payload = {
            "model": "gen3a_turbo",
            "promptText": combined_prompt[:1000],
            "ratio": ratio_param,
            "duration": int(max(5, min(10, round(duration_seconds)))),
        }
        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "X-Runway-Version": "2024-11-06",
            "Content-Type": "application/json",
        }

        try:
            with httpx.Client(timeout=self.timeout_seconds) as client:
                response = client.post(
                    f"{self.base_url}/image_to_video",
                    json=payload,
                    headers=headers,
                )
                response.raise_for_status()
                data = response.json()
        except httpx.HTTPError as exc:
            raise MediaServiceError(f"Runway video generation request failed: {exc}") from exc

        task_id = str(data.get("id") or uuid.uuid4().hex[:12])
        output_urls = data.get("output") or []
        if output_urls:
            try:
                with httpx.Client(timeout=self.timeout_seconds) as client:
                    download = client.get(output_urls[0])
                    download.raise_for_status()
                    video_path.write_bytes(download.content)
            except httpx.HTTPError as exc:
                raise MediaServiceError(f"Failed to download Runway video asset: {exc}") from exc
        else:
            self._write_stub_video(video_path, aspect_ratio=aspect_ratio, duration_seconds=duration_seconds)

        return VideoGenerationResult(
            video_path=video_path,
            aspect_ratio=aspect_ratio,
            duration_seconds=duration_seconds,
            provider_task_id=task_id,
            is_stub=False,
            metadata={"provider_response": data},
        )

    @staticmethod
    def _write_stub_video(video_path: Path, aspect_ratio: str, duration_seconds: float) -> None:
        """Create a tiny valid MP4 via ffmpeg lavfi if available, else write a deterministic stub file."""
        resolution = "640x360" if aspect_ratio == "16:9" else "360x640"
        ffmpeg_bin = shutil.which("ffmpeg")
        if ffmpeg_bin:
            cmd = [
                ffmpeg_bin,
                "-y",
                "-f",
                "lavfi",
                "-i",
                f"color=c=#111827:s={resolution}:d={duration_seconds}",
                "-c:v",
                "libx264",
                "-pix_fmt",
                "yuv420p",
                str(video_path),
            ]
            completed = subprocess.run(cmd, capture_output=True, text=True, check=False)
            if completed.returncode == 0 and video_path.exists():
                return

        # Minimal ftyp+moov stub bytes for environments without ffmpeg installed.
        video_path.write_bytes(b"\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isom")


class OpenRouterVideoClient:
    """Async video generation client using OpenRouter's /api/v1/videos endpoint."""

    def __init__(
        self,
        api_key: Optional[str] = None,
        base_url: Optional[str] = None,
        model: Optional[str] = None,
        timeout_seconds: float = 30.0,
    ) -> None:
        settings = get_settings()
        self.api_key = api_key if api_key is not None else settings.openrouter_api_key
        self.base_url = (base_url or settings.openrouter_base_url).rstrip("/")
        self.model = model or settings.openrouter_video_model
        self.timeout_seconds = timeout_seconds

    def generate_video(
        self,
        scene_prompts: list[dict[str, Any]],
        aspect_ratio: str = "16:9",
        beat_timestamps: Optional[list[float]] = None,
        duration_seconds: float = 5.0,
        output_dir: Optional[Path] = None,
    ) -> VideoGenerationResult:
        """Submit an async video job to OpenRouter, poll until complete, and download the MP4."""
        work_dir = _ensure_dir(output_dir)
        video_path = work_dir / f"openrouter_{uuid.uuid4().hex[:12]}.mp4"
        combined_prompt = " | ".join(
            str(scene.get("formatted_prompt") or scene.get("prompt") or scene.get("subject_and_action") or "")
            for scene in scene_prompts
        ).strip() or "Cinematic atmospheric music video sequence"

        if not _is_configured(self.api_key):
            logger.info("OpenRouter API key not configured; using deterministic local video stub.")
            RunwayClient._write_stub_video(video_path, aspect_ratio=aspect_ratio, duration_seconds=duration_seconds)
            return VideoGenerationResult(
                video_path=video_path,
                aspect_ratio=aspect_ratio,
                duration_seconds=duration_seconds,
                provider_task_id=f"openrouter-stub-{uuid.uuid4().hex[:8]}",
                is_stub=True,
                metadata={"scene_count": len(scene_prompts), "beat_count": len(beat_timestamps or [])},
            )

        payload = {
            "model": self.model,
            "prompt": combined_prompt[:1000],
            "aspect_ratio": aspect_ratio,
            "duration": int(max(4, min(10, round(duration_seconds)))),
        }
        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
            "HTTP-Referer": "https://sonovio.rolanbacalla.online",
            "X-Title": "Sonovio AI Music & Video Studio",
        }

        try:
            with httpx.Client(timeout=self.timeout_seconds) as client:
                response = client.post(f"{self.base_url}/videos", json=payload, headers=headers)
                response.raise_for_status()
                data = response.json()
        except httpx.HTTPError as exc:
            raise MediaServiceError(f"OpenRouter video generation request failed: {exc}") from exc

        job_id = str(data.get("id") or data.get("job_id") or uuid.uuid4().hex[:12])
        polling_url = data.get("polling_url") or f"{self.base_url}/videos/{job_id}"
        video_url = self._extract_video_url(data)

        if not video_url:
            settings = get_settings()
            for _ in range(max(1, settings.video_max_poll_attempts)):
                time.sleep(max(0.0, settings.video_poll_interval_seconds))
                try:
                    with httpx.Client(timeout=self.timeout_seconds) as client:
                        poll_resp = client.get(polling_url, headers=headers)
                        poll_resp.raise_for_status()
                        poll_data = poll_resp.json()
                except httpx.HTTPError as exc:
                    raise MediaServiceError(f"OpenRouter video polling failed: {exc}") from exc

                status_val = str(poll_data.get("status") or "").lower()
                video_url = self._extract_video_url(poll_data)
                if video_url or status_val in {"completed", "succeeded"}:
                    break
                if status_val in {"failed", "error", "cancelled"}:
                    raise MediaServiceError(
                        f"OpenRouter video generation failed: {poll_data.get('error') or status_val}"
                    )

        if video_url:
            try:
                with httpx.Client(timeout=self.timeout_seconds) as client:
                    download = client.get(video_url)
                    download.raise_for_status()
                    video_path.write_bytes(download.content)
            except httpx.HTTPError as exc:
                raise MediaServiceError(f"Failed to download OpenRouter video asset: {exc}") from exc
        else:
            raise MediaServiceError("OpenRouter video job timed out before returning a video URL.")

        return VideoGenerationResult(
            video_path=video_path,
            aspect_ratio=aspect_ratio,
            duration_seconds=duration_seconds,
            provider_task_id=job_id,
            is_stub=False,
            metadata={"model": self.model, "provider_response": data},
        )

    @staticmethod
    def _extract_video_url(payload: dict[str, Any]) -> Optional[str]:
        """Extract the downloadable MP4 URL from OpenRouter video responses."""
        if payload.get("video_url"):
            return str(payload["video_url"])
        if payload.get("url"):
            return str(payload["url"])
        output = payload.get("output")
        if isinstance(output, list) and output:
            first = output[0]
            return str(first.get("url") if isinstance(first, dict) else first)
        if isinstance(output, dict) and output.get("url"):
            return str(output["url"])
        assets = payload.get("assets")
        if isinstance(assets, list) and assets and isinstance(assets[0], dict) and assets[0].get("url"):
            return str(assets[0]["url"])
        return None


def detect_beat_timestamps(
    audio_path: str | Path,
    fallback_bpm: int = 120,
    default_duration_seconds: float = 4.0,
) -> BeatAnalysisResult:
    """Detect beat timestamps in seconds using librosa, with a deterministic BPM grid fallback."""
    path = Path(audio_path)
    if not path.exists():
        raise MediaServiceError(f"Audio file not found for beat detection: {path}")

    try:
        import librosa  # type: ignore

        y, sr = librosa.load(str(path), sr=None, mono=True)
        tempo, beat_frames = librosa.beat.beat_track(y=y, sr=sr)
        beat_times = librosa.frames_to_time(beat_frames, sr=sr)
        tempo_value = float(tempo[0]) if hasattr(tempo, "__len__") else float(tempo)
        timestamps = [round(float(t), 3) for t in beat_times]
        if timestamps:
            return BeatAnalysisResult(
                tempo_bpm=round(tempo_value or float(fallback_bpm), 2),
                beat_timestamps=timestamps,
                method="librosa",
            )
    except Exception as exc:
        logger.debug("librosa beat detection unavailable or returned empty beats, using fallback grid: %s", exc)

    duration = default_duration_seconds
    try:
        with wave.open(str(path), "rb") as wav_file:
            frames = wav_file.getnframes()
            rate = wav_file.getframerate()
            if rate > 0 and frames > 0:
                duration = frames / rate
    except Exception:
        pass

    step = 60.0 / max(40, fallback_bpm)
    timestamps = []
    current = 0.0
    while current < duration:
        timestamps.append(round(current, 3))
        current += step

    return BeatAnalysisResult(
        tempo_bpm=float(fallback_bpm),
        beat_timestamps=timestamps,
        method="bpm_grid_fallback",
    )


def mux_audio_video(
    video_path: str | Path,
    audio_path: str | Path,
    output_path: str | Path,
    timeout_seconds: int = 120,
) -> Path:
    """Mux video and audio tracks into a single MP4 via ffmpeg subprocess."""
    video = Path(video_path)
    audio = Path(audio_path)
    output = Path(output_path)
    output.parent.mkdir(parents=True, exist_ok=True)

    cmd = [
        "ffmpeg",
        "-y",
        "-i",
        str(video),
        "-i",
        str(audio),
        "-c:v",
        "copy",
        "-c:a",
        "aac",
        "-shortest",
        str(output),
    ]

    try:
        completed = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            check=False,
            timeout=timeout_seconds,
        )
    except FileNotFoundError as exc:
        raise MediaServiceError("ffmpeg binary was not found on PATH.") from exc
    except subprocess.TimeoutExpired as exc:
        raise MediaServiceError(f"ffmpeg muxing timed out after {timeout_seconds}s.") from exc

    if completed.returncode != 0:
        stderr = (completed.stderr or "").strip()
        raise MediaServiceError(f"ffmpeg muxing failed (exit {completed.returncode}): {stderr}")

    return output


class R2StorageClient:
    """Cloudflare R2 (S3-compatible) upload and presigned URL generator via boto3."""

    def __init__(
        self,
        endpoint_url: Optional[str] = None,
        access_key: Optional[str] = None,
        secret_key: Optional[str] = None,
        bucket_name: Optional[str] = None,
        s3_client: Any = None,
    ) -> None:
        settings = get_settings()
        self.endpoint_url = endpoint_url if endpoint_url is not None else settings.r2_endpoint
        self.access_key = access_key if access_key is not None else settings.r2_access_key
        self.secret_key = secret_key if secret_key is not None else settings.r2_secret_key
        self.bucket_name = bucket_name or settings.r2_bucket_name
        self.default_expiry = settings.r2_presigned_expiry_seconds
        self._s3_client = s3_client

    @property
    def is_configured(self) -> bool:
        """Return True when R2 credentials and endpoint are configured (or a client was injected)."""
        if self._s3_client is not None:
            return True
        return (
            _is_configured(self.endpoint_url)
            and _is_configured(self.access_key)
            and _is_configured(self.secret_key)
            and _is_configured(self.bucket_name)
        )

    def _get_client(self) -> Any:
        """Lazily build and cache a boto3 S3 client configured for Cloudflare R2."""
        if self._s3_client is not None:
            return self._s3_client

        import boto3  # type: ignore
        from botocore.config import Config  # type: ignore

        self._s3_client = boto3.client(
            "s3",
            endpoint_url=self.endpoint_url,
            aws_access_key_id=self.access_key,
            aws_secret_access_key=self.secret_key,
            region_name="auto",
            config=Config(signature_version="s3v4"),
        )
        return self._s3_client

    def upload_file(
        self,
        local_path: str | Path,
        object_key: str,
        content_type: Optional[str] = None,
    ) -> str:
        """Upload a local media file to Cloudflare R2 and return its object key."""
        source = Path(local_path)
        if not source.exists():
            raise MediaServiceError(f"Cannot upload missing file: {source}")

        if not self.is_configured:
            logger.info("R2 credentials not configured; returning stub object key for %s.", object_key)
            return object_key

        extra_args = {"ContentType": content_type} if content_type else None
        client = self._get_client()
        try:
            if extra_args:
                client.upload_file(str(source), self.bucket_name, object_key, ExtraArgs=extra_args)
            else:
                client.upload_file(str(source), self.bucket_name, object_key)
        except Exception as exc:
            raise MediaServiceError(f"R2 upload failed for {object_key}: {exc}") from exc

        return object_key

    def generate_presigned_url(
        self,
        object_key: str,
        expires_in: Optional[int] = None,
    ) -> str:
        """Generate a time-limited presigned GET URL for an uploaded R2 object."""
        ttl = expires_in or self.default_expiry
        if not self.is_configured:
            return f"https://r2-stub.local/{self.bucket_name}/{object_key}?expires={ttl}"

        client = self._get_client()
        try:
            return str(
                client.generate_presigned_url(
                    "get_object",
                    Params={"Bucket": self.bucket_name, "Key": object_key},
                    ExpiresIn=ttl,
                )
            )
        except Exception as exc:
            raise MediaServiceError(f"Failed to generate R2 presigned URL for {object_key}: {exc}") from exc

    def upload_and_presign(
        self,
        local_path: str | Path,
        object_key: str,
        content_type: Optional[str] = None,
        expires_in: Optional[int] = None,
    ) -> str:
        """Upload a file to Cloudflare R2 and immediately return its presigned download URL."""
        self.upload_file(local_path, object_key, content_type=content_type)
        return self.generate_presigned_url(object_key, expires_in=expires_in)
