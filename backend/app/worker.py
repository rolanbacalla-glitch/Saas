"""Celery worker configuration and end-to-end media generation pipeline."""

from __future__ import annotations

import asyncio
import inspect
import logging
import shutil
import uuid
from pathlib import Path
from typing import Any, Callable, Optional

from app.config import get_settings
from app.db import get_repository
from app.services.media import (
    MediaServiceError,
    OpenRouterVideoClient,
    R2StorageClient,
    RunwayClient,
    SunoClient,
    _is_configured,
    detect_beat_timestamps,
    mux_audio_video,
)

logger = logging.getLogger(__name__)

try:
    from celery import Celery  # type: ignore

    _HAS_CELERY = True
except ImportError:  # pragma: no cover - fallback when celery is absent in minimal envs
    _HAS_CELERY = False

    class Celery:  # type: ignore[no-redef]
        """Lightweight Celery shim used only when celery is not installed."""

        def __init__(self, main: str, **kwargs: Any) -> None:
            self.main = main
            self.conf: dict[str, Any] = dict(kwargs)

        def task(self, *args: Any, **kwargs: Any) -> Callable[[Callable[..., Any]], Callable[..., Any]]:
            def decorator(fn: Callable[..., Any]) -> Callable[..., Any]:
                fn.delay = lambda *a, **kw: None  # type: ignore[attr-defined]
                fn.apply_async = lambda *a, **kw: None  # type: ignore[attr-defined]
                return fn

            return decorator


def create_celery_app() -> Celery:
    """Create and configure the Celery application instance."""
    settings = get_settings()
    app = Celery(
        "ai_music_video_studio",
        broker=settings.redis_url,
        backend=settings.redis_url,
    )
    if _HAS_CELERY:
        app.conf.update(
            task_serializer="json",
            result_serializer="json",
            accept_content=["json"],
            timezone="UTC",
            enable_utc=True,
            broker_connection_retry_on_startup=False,
            broker_transport_options={
                "socket_connect_timeout": 0.5,
                "socket_timeout": 0.5,
                "retry_on_timeout": False,
                "max_retries": 0,
            },
            redis_socket_connect_timeout=0.5,
            redis_socket_timeout=0.5,
        )
    return app


celery_app = create_celery_app()


def _to_plain_data(value: Any) -> Any:
    """Recursively convert Pydantic models and dataclasses into JSON-serialisable primitives."""
    if value is None:
        return None
    if hasattr(value, "model_dump"):
        return value.model_dump()
    if isinstance(value, dict):
        return {str(k): _to_plain_data(v) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_to_plain_data(item) for item in value]
    return value


def _run_maybe_async(func: Callable[..., Any], *args: Any, **kwargs: Any) -> Any:
    """Invoke either a synchronous function or an async coroutine function."""
    if inspect.iscoroutinefunction(func):
        try:
            loop = asyncio.get_running_loop()
        except RuntimeError:
            loop = None
        if loop and loop.is_running():
            # Run inside a dedicated thread loop when already inside an active event loop.
            import concurrent.futures

            with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
                return pool.submit(asyncio.run, func(*args, **kwargs)).result()
        return asyncio.run(func(*args, **kwargs))
    result = func(*args, **kwargs)
    if inspect.isawaitable(result):
        return asyncio.run(result)
    return result


def _fallback_agent_plan(prompt: str, aspect_ratio: str) -> dict[str, Any]:
    """Produce a deterministic creative plan when the agents package is unavailable."""
    brief = {
        "title": "Studio Synthesis",
        "prompt": prompt,
        "bpm": 116,
        "musical_arc": "Atmospheric intro building into a driving synth chorus and reflective outro",
        "visual_theme": "Moody nocturnal cinematography with glowing cyan and amber accents",
        "aspect_ratio": aspect_ratio,
        "sections": [
            {"section": "Intro", "start_sec": 0, "end_sec": 4, "energy": "low"},
            {"section": "Verse", "start_sec": 4, "end_sec": 12, "energy": "medium"},
            {"section": "Chorus", "start_sec": 12, "end_sec": 24, "energy": "high"},
            {"section": "Outro", "start_sec": 24, "end_sec": 30, "energy": "low"},
        ],
    }
    music = {
        "style_tags": "cinematic synthwave, lush analogue pads, warm bass, 116 bpm",
        "lyrics": (
            "[Intro]\nSoft neon rain across the glass\n\n"
            "[Verse]\nFootsteps echo down the quiet avenue\n\n"
            "[Chorus]\nWe chase the horizon in electric blue\n\n"
            "[Outro]\nFade into the morning glow"
        ),
        "bpm": 116,
    }
    scenes = [
        {
            "timestamp_range": "00:00-00:08",
            "subject_and_action": f"A lone silhouette walking beneath rain-slicked streetlights inspired by: {prompt}",
            "environment_and_lighting": "Nocturnal city avenue bathed in deep indigo and warm amber reflections",
            "camera_movement": "Slow forward dolly glide",
            "style": "Anamorphic 35mm film grain, rich contrast",
            "character_seed": "seed-aurora-42",
            "formatted_prompt": (
                f"A lone silhouette walking beneath rain-slicked streetlights ({prompt}) + "
                "Nocturnal city avenue bathed in deep indigo and warm amber reflections + "
                "Slow forward dolly glide + Anamorphic 35mm film grain, rich contrast"
            ),
        },
        {
            "timestamp_range": "00:08-00:16",
            "subject_and_action": "The protagonist pauses by an illuminated rooftop overlooking the skyline",
            "environment_and_lighting": "Electric cyan haze slicing through drifting mist",
            "camera_movement": "Sweeping crane arc",
            "style": "Anamorphic 35mm film grain, rich contrast",
            "character_seed": "seed-aurora-42",
            "formatted_prompt": (
                "The protagonist pauses by an illuminated rooftop overlooking the skyline + "
                "Electric cyan haze slicing through drifting mist + "
                "Sweeping crane arc + Anamorphic 35mm film grain, rich contrast"
            ),
        },
    ]
    return {
        "production_brief": brief,
        "music_output": music,
        "scene_prompts": scenes,
    }


def _generate_agent_plan(user_id: str, prompt: str, aspect_ratio: str) -> dict[str, Any]:
    """Invoke LangGraph generation pipeline if available, else return deterministic fallback."""
    try:
        from app.agents.graph import run_generation_pipeline  # type: ignore

        raw_result = _run_maybe_async(
            run_generation_pipeline,
            user_id=user_id,
            prompt=prompt,
            aspect_ratio=aspect_ratio,
        )
        plain = _to_plain_data(raw_result) or {}
        brief = plain.get("production_brief") or {}
        music = plain.get("music_output") or {}
        visual = plain.get("visual_output") or plain.get("visual_director_output") or {}
        scenes = plain.get("scene_prompts") or visual.get("scenes") or visual.get("scene_prompts") or []
        if brief or music or scenes:
            return {
                "production_brief": brief,
                "music_output": music,
                "scene_prompts": scenes,
            }
    except ImportError:
        logger.info("app.agents.graph not available yet; using fallback creative plan.")
    except Exception as exc:
        logger.warning("Agent pipeline failed (%s); using fallback creative plan.", exc)

    return _fallback_agent_plan(prompt, aspect_ratio)


def run_generation_job(job_id: str) -> dict[str, Any]:
    """Execute the full audio, beat-sync video, ffmpeg muxing, and R2 upload workflow for a job."""
    repo = get_repository()
    settings = get_settings()
    job = repo.get_job(job_id)
    if job is None:
        logger.error("Worker received unknown job_id: %s", job_id)
        return {"job_id": job_id, "status": "failed", "error_message": "Job not found."}

    work_dir = Path(settings.media_work_dir) / job_id
    work_dir.mkdir(parents=True, exist_ok=True)
    r2_client = R2StorageClient()

    try:
        # Stage 1: Creative planning + Suno audio generation + librosa beat detection
        repo.update_job(job_id, status="generating_audio")
        plan = _generate_agent_plan(
            user_id=job["user_id"],
            prompt=job["prompt"],
            aspect_ratio=job["aspect_ratio"],
        )
        production_brief = _to_plain_data(plan.get("production_brief")) or {}
        music_output = _to_plain_data(plan.get("music_output")) or {}
        scene_prompts = _to_plain_data(plan.get("scene_prompts")) or []

        repo.update_job(
            job_id,
            production_brief=production_brief,
            scene_prompts=scene_prompts,
        )

        bpm = int(production_brief.get("bpm") or music_output.get("bpm") or 116)
        style_tags = str(music_output.get("style_tags") or "cinematic synthwave, 116 bpm")[:120]
        lyrics = str(music_output.get("lyrics") or "[Intro]\nInstrumental pulse")

        suno_result = SunoClient().generate_audio(
            style_tags=style_tags,
            lyrics=lyrics,
            title=str(production_brief.get("title") or "Studio Track"),
            bpm=bpm,
            output_dir=work_dir,
        )
        beat_analysis = detect_beat_timestamps(suno_result.audio_path, fallback_bpm=bpm)
        audio_key = f"jobs/{job_id}/audio_{uuid.uuid4().hex[:8]}.wav"
        audio_url = r2_client.upload_and_presign(
            suno_result.audio_path,
            audio_key,
            content_type="audio/wav",
        )
        repo.update_job(job_id, audio_url=audio_url)

        # Stage 2: Video generation (OpenRouter async video API or Runway fallback) synced to beat timestamps
        repo.update_job(job_id, status="generating_video")
        use_openrouter_video = settings.video_provider == "openrouter" or (
            settings.video_provider == "auto" and _is_configured(settings.openrouter_api_key)
        )
        video_client = OpenRouterVideoClient() if use_openrouter_video else RunwayClient()
        runway_result = video_client.generate_video(
            scene_prompts=scene_prompts,
            aspect_ratio=job["aspect_ratio"],
            beat_timestamps=beat_analysis.beat_timestamps,
            output_dir=work_dir,
        )
        video_key = f"jobs/{job_id}/video_{uuid.uuid4().hex[:8]}.mp4"
        video_url = r2_client.upload_and_presign(
            runway_result.video_path,
            video_key,
            content_type="video/mp4",
        )
        repo.update_job(job_id, video_url=video_url)

        # Stage 3: Mux audio & video with ffmpeg and upload final deliverable to R2
        repo.update_job(job_id, status="stitching")
        final_local_path = work_dir / f"final_{job_id[:8]}.mp4"
        try:
            muxed_path = mux_audio_video(
                video_path=runway_result.video_path,
                audio_path=suno_result.audio_path,
                output_path=final_local_path,
            )
        except MediaServiceError as exc:
            if "not found on PATH" in str(exc) and settings.environment != "production":
                logger.warning("ffmpeg not installed in local environment; using raw video as final stub.")
                shutil.copyfile(runway_result.video_path, final_local_path)
                muxed_path = final_local_path
            else:
                raise

        final_key = f"jobs/{job_id}/final_{uuid.uuid4().hex[:8]}.mp4"
        final_video_url = r2_client.upload_and_presign(
            muxed_path,
            final_key,
            content_type="video/mp4",
        )

        completed_job = repo.update_job(
            job_id,
            status="completed",
            final_video_url=final_video_url,
            error_message=None,
        )
        return completed_job or {"job_id": job_id, "status": "completed", "final_video_url": final_video_url}
    except Exception as exc:
        logger.exception("Generation pipeline failed for job %s", job_id)
        failed_job = repo.update_job(
            job_id,
            status="failed",
            error_message=f"Media generation failed: {exc}",
        )
        return failed_job or {"job_id": job_id, "status": "failed", "error_message": str(exc)}


@celery_app.task(name="app.worker.generate_music_video_task")
def generate_music_video_task(job_id: str) -> dict[str, Any]:
    """Celery task entry point for asynchronous music video generation."""
    return run_generation_job(job_id)


def enqueue_generation_job(job_id: str) -> bool:
    """Dispatch a generation job to Celery without blocking HTTP callers when Redis is offline."""
    if not _HAS_CELERY:
        logger.info("Celery not installed; job %s remains queued in repository.", job_id)
        return False

    try:
        generate_music_video_task.apply_async(args=[job_id], retry=False)
        return True
    except Exception as exc:
        logger.warning("Unable to enqueue Celery task for job %s (Redis unavailable?): %s", job_id, exc)
        return False
