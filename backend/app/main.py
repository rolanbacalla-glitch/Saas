"""FastAPI application entrypoint for the AI Music & Video Studio."""

from __future__ import annotations

import logging
import socket
import uuid
from datetime import datetime, timezone
from typing import Any, Literal, Optional
from urllib.parse import urlparse

from fastapi import FastAPI, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field, field_validator

from app.config import get_settings
from app.db import get_repository
from app.worker import _run_maybe_async, _to_plain_data, enqueue_generation_job

logger = logging.getLogger(__name__)


class GenerateProjectRequest(BaseModel):
    """Request payload for creating a new music video generation job."""

    prompt: str = Field(..., min_length=1, max_length=2000)
    aspect_ratio: Literal["16:9", "9:16"] = "16:9"
    user_id: Optional[str] = None

    @field_validator("prompt")
    @classmethod
    def validate_non_blank_prompt(cls, value: str) -> str:
        """Reject whitespace-only prompts."""
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Prompt must not be blank.")
        return cleaned


class GenerateProjectResponse(BaseModel):
    """HTTP 202 acknowledgement returned immediately after queuing a job."""

    job_id: str
    status: Literal["queued"]


class JobStatusResponse(BaseModel):
    """Detailed job status and generated media artefacts for polling clients."""

    job_id: str
    user_id: str
    status: Literal[
        "queued",
        "generating_audio",
        "generating_video",
        "stitching",
        "completed",
        "failed",
    ]
    prompt: str
    aspect_ratio: Literal["16:9", "9:16"]
    audio_url: Optional[str] = None
    video_url: Optional[str] = None
    final_video_url: Optional[str] = None
    production_brief: Optional[dict[str, Any]] = None
    scene_prompts: Optional[list[dict[str, Any]] | dict[str, Any]] = None
    error_message: Optional[str] = None
    created_at: str
    updated_at: str


class JobFeedbackRequest(BaseModel):
    """User feedback payload for approving a render or regenerating a scene."""

    action: Literal["approve", "regenerate"]
    scene_index: Optional[int] = Field(default=None, ge=0)
    feedback_text: Optional[str] = Field(default=None, max_length=1000)
    user_id: Optional[str] = None


class JobFeedbackResponse(BaseModel):
    """Response returned after updating agent memory and optionally queuing regeneration."""

    job_id: str
    action: Literal["approve", "regenerate"]
    memory_updated: bool
    updated_preferences: dict[str, Any]
    new_job_id: Optional[str] = None


class UserMemoryResponse(BaseModel):
    """User aesthetic preferences and recent episodic memory logs."""

    user_id: str
    preferences: dict[str, Any]
    recent_logs: list[dict[str, Any]]


def _check_redis_reachable(redis_url: str) -> str:
    """Perform a fast TCP probe to check whether the Redis broker is reachable."""
    parsed = urlparse(redis_url)
    host = parsed.hostname
    port = parsed.port or 6379
    if not host:
        return "unconfigured"
    try:
        with socket.create_connection((host, port), timeout=0.25):
            return "available"
    except OSError:
        return "unavailable"


def _apply_fallback_feedback_update(
    user_id: str,
    job_id: str,
    action: str,
    feedback_text: Optional[str],
    scene_index: Optional[int],
) -> dict[str, Any]:
    """Deterministically update user preferences in the repository when agents graph is absent."""
    repo = get_repository()
    current_memory = repo.get_user_memory(user_id)
    preferences = dict(current_memory.get("preferences") or {})
    liked_styles = list(preferences.get("liked_styles") or [])
    disliked_elements = list(preferences.get("disliked_elements") or [])

    cleaned_feedback = (feedback_text or "").strip()
    if action == "approve" and cleaned_feedback and cleaned_feedback not in liked_styles:
        liked_styles.append(cleaned_feedback[:80])
    elif action == "regenerate" and cleaned_feedback:
        lower = cleaned_feedback.lower()
        if lower.startswith(("avoid ", "no ", "remove ", "less ")) and cleaned_feedback not in disliked_elements:
            disliked_elements.append(cleaned_feedback[:80])
        elif f"scene {scene_index}: {cleaned_feedback[:60]}" not in liked_styles:
            prefix = f"scene {scene_index}: " if scene_index is not None else ""
            liked_styles.append(f"{prefix}{cleaned_feedback[:60]}")

    preferences["liked_styles"] = liked_styles
    preferences["disliked_elements"] = disliked_elements

    log_entry = {
        "id": str(uuid.uuid4()),
        "user_id": user_id,
        "job_id": job_id,
        "scene_index": scene_index,
        "feedback_action": action,
        "summary": (
            cleaned_feedback
            or (f"Approved render for job {job_id}" if action == "approve" else f"Requested regeneration for job {job_id}")
        ),
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    updated = repo.update_user_memory(user_id, preferences, log_entry=log_entry)
    return {
        "memory_updated": True,
        "updated_preferences": updated,
    }


def _invoke_feedback_memory_update(
    user_id: str,
    job_id: str,
    action: str,
    feedback_text: Optional[str],
    scene_index: Optional[int],
) -> dict[str, Any]:
    """Invoke `app.agents.graph.run_feedback_memory_update` with graceful fallback."""
    try:
        from app.agents.graph import run_feedback_memory_update  # type: ignore

        raw = _run_maybe_async(
            run_feedback_memory_update,
            user_id=user_id,
            job_id=job_id,
            action=action,
            feedback_text=feedback_text,
            scene_index=scene_index,
        )
        plain = _to_plain_data(raw) or {}
        if isinstance(plain, dict) and (
            "updated_preferences" in plain or "preferences" in plain
        ):
            updated_prefs = plain.get("updated_preferences") or plain.get("preferences") or {}
            memory_updated = bool(plain.get("memory_updated", True))
            repo = get_repository()
            repo.update_user_memory(
                user_id,
                updated_prefs,
                log_entry={
                    "id": str(uuid.uuid4()),
                    "user_id": user_id,
                    "job_id": job_id,
                    "scene_index": scene_index,
                    "feedback_action": action,
                    "summary": feedback_text or f"Feedback recorded ({action})",
                    "created_at": datetime.now(timezone.utc).isoformat(),
                },
            )
            return {
                "memory_updated": memory_updated,
                "updated_preferences": updated_prefs,
            }
    except ImportError:
        logger.info("app.agents.graph not merged yet; applying fallback feedback memory update.")
    except Exception as exc:
        logger.warning("Agent feedback memory update failed (%s); using fallback update.", exc)

    return _apply_fallback_feedback_update(
        user_id=user_id,
        job_id=job_id,
        action=action,
        feedback_text=feedback_text,
        scene_index=scene_index,
    )


def create_app() -> FastAPI:
    """Create and configure the FastAPI application."""
    settings = get_settings()
    application = FastAPI(
        title=settings.app_name,
        version="0.1.0",
        description="Orchestration API for AI music generation, beat-synchronised video, and agent memory.",
    )

    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @application.get("/health", tags=["system"])
    def health_check() -> dict[str, str]:
        """Return service readiness and dependency status without blocking."""
        repo = get_repository()
        db_status = "postgres" if repo.is_postgres_available() else "memory_fallback"
        redis_status = _check_redis_reachable(settings.redis_url)
        return {
            "status": "ok",
            "service": "ai-music-video-studio-api",
            "database": db_status,
            "redis": redis_status,
        }

    @application.post(
        "/api/v1/projects/generate",
        response_model=GenerateProjectResponse,
        status_code=status.HTTP_202_ACCEPTED,
        tags=["projects"],
    )
    def generate_project(payload: GenerateProjectRequest) -> GenerateProjectResponse:
        """Create a queued generation job, dispatch Celery worker task, and return HTTP 202."""
        repo = get_repository()
        job = repo.create_job(
            prompt=payload.prompt,
            aspect_ratio=payload.aspect_ratio,
            user_id=payload.user_id,
        )
        enqueue_generation_job(job["job_id"])
        return GenerateProjectResponse(job_id=job["job_id"], status="queued")

    @application.get(
        "/api/v1/jobs/{job_id}",
        response_model=JobStatusResponse,
        tags=["jobs"],
    )
    def get_job_status(job_id: str) -> JobStatusResponse:
        """Return real-time job status, creative outputs, and generated media URLs."""
        repo = get_repository()
        job = repo.get_job(job_id)
        if job is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Job '{job_id}' was not found.",
            )
        return JobStatusResponse(**job)

    @application.post(
        "/api/v1/jobs/{job_id}/feedback",
        response_model=JobFeedbackResponse,
        tags=["jobs"],
    )
    def submit_job_feedback(
        job_id: str,
        payload: JobFeedbackRequest,
    ) -> JobFeedbackResponse:
        """Update agent memory from user feedback and optionally queue a regeneration job."""
        repo = get_repository()
        job = repo.get_job(job_id)
        if job is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Job '{job_id}' was not found.",
            )

        effective_user_id = payload.user_id or job["user_id"]
        memory_result = _invoke_feedback_memory_update(
            user_id=effective_user_id,
            job_id=job_id,
            action=payload.action,
            feedback_text=payload.feedback_text,
            scene_index=payload.scene_index,
        )

        new_job_id: Optional[str] = None
        if payload.action == "regenerate":
            scene_note = (
                f" (focus on scene {payload.scene_index})"
                if payload.scene_index is not None
                else ""
            )
            feedback_note = (
                f" — refinement: {payload.feedback_text.strip()}"
                if payload.feedback_text and payload.feedback_text.strip()
                else ""
            )
            regenerated_prompt = f"{job['prompt']}{scene_note}{feedback_note}"
            new_job = repo.create_job(
                prompt=regenerated_prompt,
                aspect_ratio=job["aspect_ratio"],
                user_id=effective_user_id,
            )
            enqueue_generation_job(new_job["job_id"])
            new_job_id = new_job["job_id"]

        return JobFeedbackResponse(
            job_id=job_id,
            action=payload.action,
            memory_updated=bool(memory_result["memory_updated"]),
            updated_preferences=dict(memory_result["updated_preferences"]),
            new_job_id=new_job_id,
        )

    @application.get(
        "/api/v1/users/{user_id}/memory",
        response_model=UserMemoryResponse,
        tags=["memory"],
    )
    def get_user_memory(user_id: str) -> UserMemoryResponse:
        """Retrieve a user's learned agent preferences and recent memory logs."""
        repo = get_repository()
        memory = repo.get_user_memory(user_id)
        return UserMemoryResponse(
            user_id=memory["user_id"],
            preferences=memory["preferences"],
            recent_logs=memory["recent_logs"],
        )

    return application


app = create_app()
