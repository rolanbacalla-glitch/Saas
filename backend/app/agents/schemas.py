"""Pydantic v2 schemas and LangGraph state definitions for the creative agent team.

All docstrings and validation messages use British English (en-GB).
"""

from __future__ import annotations

import re
from datetime import datetime, timezone
from typing import Any, Literal, Optional, TypedDict

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    ValidationInfo,
    computed_field,
    field_validator,
    model_validator,
)

REQUIRED_LYRIC_SECTIONS: tuple[str, ...] = ("[Intro]", "[Verse]", "[Chorus]", "[Outro]")
_SECTION_PATTERNS: dict[str, re.Pattern[str]] = {
    "[Intro]": re.compile(r"\[Intro\]", re.IGNORECASE),
    "[Verse]": re.compile(r"\[Verse(?:\s+\d+)?\]", re.IGNORECASE),
    "[Chorus]": re.compile(r"\[Chorus(?:\s+\d+)?\]", re.IGNORECASE),
    "[Outro]": re.compile(r"\[Outro\]", re.IGNORECASE),
}


def _format_timestamp(seconds: float) -> str:
    """Format seconds into MM:SS timestamp text."""
    total_seconds = max(0, int(round(seconds)))
    minutes, secs = divmod(total_seconds, 60)
    return f"{minutes:02d}:{secs:02d}"


def _contains_disliked_term(text: str, disliked_elements: list[str]) -> Optional[str]:
    """Return the first disliked term found in text (case-insensitive), or None."""
    lowered = text.lower()
    for term in disliked_elements:
        cleaned = term.strip().lower()
        if not cleaned:
            continue
        pattern = re.compile(rf"\b{re.escape(cleaned)}\b", re.IGNORECASE)
        if pattern.search(lowered):
            return term.strip()
    return None


class UserMemoryProfile(BaseModel):
    """Long-term user creative preferences stored in ``user_agent_memory``."""

    model_config = ConfigDict(validate_assignment=True)

    liked_styles: list[str] = Field(
        default_factory=list,
        description="Musical and visual styles favoured by the user.",
    )
    disliked_elements: list[str] = Field(
        default_factory=list,
        description="Elements, instruments, or visual tropes to exclude.",
    )
    preferred_bpm_range: tuple[int, int] = Field(
        default=(90, 128),
        description="Preferred tempo range as (min_bpm, max_bpm).",
    )
    preferred_colour_palette: list[str] = Field(
        default_factory=list,
        description="Preferred colour palette descriptors for visual scenes.",
    )
    character_seeds: dict[str, str] = Field(
        default_factory=dict,
        description="Persistent character seed identifiers for visual continuity.",
    )

    @field_validator("preferred_bpm_range")
    @classmethod
    def validate_bpm_range(cls, value: tuple[int, int]) -> tuple[int, int]:
        """Ensure BPM bounds are valid and ordered."""
        min_bpm, max_bpm = value
        if min_bpm < 40 or max_bpm > 240:
            raise ValueError("preferred_bpm_range values must lie between 40 and 240 BPM.")
        if min_bpm > max_bpm:
            raise ValueError("preferred_bpm_range minimum cannot exceed maximum.")
        return (int(min_bpm), int(max_bpm))

    @field_validator("liked_styles", "disliked_elements", "preferred_colour_palette")
    @classmethod
    def normalise_string_lists(cls, values: list[str]) -> list[str]:
        """Trim whitespace and deduplicate entries while preserving order."""
        seen: set[str] = set()
        result: list[str] = []
        for item in values:
            cleaned = item.strip()
            key = cleaned.lower()
            if cleaned and key not in seen:
                seen.add(key)
                result.append(cleaned)
        return result


class ProjectMemoryMatch(BaseModel):
    """Similarity-ranked past project entry retrieved from ``project_memory_logs``."""

    id: Optional[str] = None
    user_id: str
    job_id: Optional[str] = None
    prompt: str
    summary: str = ""
    feedback: Optional[str] = None
    similarity: float = Field(default=0.0, ge=0.0, le=1.0)
    metadata: dict[str, Any] = Field(default_factory=dict)
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class TimestampedSection(BaseModel):
    """Single structural section within a production brief."""

    section_name: str = Field(..., min_length=1)
    start_sec: float = Field(..., ge=0.0)
    end_sec: float = Field(..., gt=0.0)
    mood: str = ""
    description: str = ""

    @model_validator(mode="after")
    def validate_time_bounds(self) -> TimestampedSection:
        """Ensure end timestamp strictly follows start timestamp."""
        if self.end_sec <= self.start_sec:
            raise ValueError("end_sec must be greater than start_sec.")
        return self


class ProductionBrief(BaseModel):
    """Structured creative direction synthesised by the Creative Director node."""

    title: str = Field(default="Untitled Production", min_length=1)
    sections: list[TimestampedSection] = Field(..., min_length=1)
    bpm: int = Field(..., ge=40, le=240)
    musical_arc: str = Field(..., min_length=1)
    visual_theme: str = Field(..., min_length=1)
    aspect_ratio: Literal["16:9", "9:16"] = "16:9"
    colour_palette: list[str] = Field(default_factory=list)
    total_duration_sec: float = Field(default=32.0, gt=0.0)


class MusicOutput(BaseModel):
    """Suno-compatible music prompt specification produced by the Music Producer node."""

    style_tags: str = Field(
        ...,
        min_length=1,
        max_length=120,
        description="Comma-separated style tags strictly capped at 120 characters.",
    )
    lyrics: str = Field(
        ...,
        min_length=1,
        description="Structured lyrics containing [Intro], [Verse], [Chorus], and [Outro].",
    )
    bpm: Optional[int] = Field(default=None, ge=40, le=240)
    duration_sec: Optional[float] = Field(default=None, gt=0.0)
    disliked_elements: list[str] = Field(
        default_factory=list,
        exclude=True,
        description="Optional disliked terms validated against style_tags and lyrics.",
    )

    @field_validator("style_tags")
    @classmethod
    def validate_style_tags(cls, value: str) -> str:
        """Validate style tags are non-empty and within the strict 120-character limit."""
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("style_tags must not be empty.")
        if len(cleaned) > 120:
            raise ValueError(
                f"style_tags exceeds the strict 120-character limit (got {len(cleaned)})."
            )
        return cleaned

    @field_validator("lyrics")
    @classmethod
    def validate_lyrics_structure(cls, value: str) -> str:
        """Validate lyrics include all required structural markers."""
        cleaned = value.strip()
        missing = [
            section
            for section, pattern in _SECTION_PATTERNS.items()
            if not pattern.search(cleaned)
        ]
        if missing:
            raise ValueError(
                f"lyrics must contain all required sections; missing: {', '.join(missing)}."
            )
        return cleaned

    @model_validator(mode="after")
    def validate_disliked_elements(self, info: ValidationInfo) -> MusicOutput:
        """Ensure neither style_tags nor lyrics include any disliked elements."""
        disliked: list[str] = list(self.disliked_elements)
        if info.context and isinstance(info.context, dict):
            ctx_disliked = info.context.get("disliked_elements") or []
            disliked.extend(str(item) for item in ctx_disliked)

        if not disliked:
            return self

        bad_tag = _contains_disliked_term(self.style_tags, disliked)
        if bad_tag:
            raise ValueError(f"style_tags contains disliked element '{bad_tag}'.")

        bad_lyric = _contains_disliked_term(self.lyrics, disliked)
        if bad_lyric:
            raise ValueError(f"lyrics contains disliked element '{bad_lyric}'.")

        return self


class ScenePrompt(BaseModel):
    """Single visual scene specification for video generation."""

    scene_index: int = Field(default=0, ge=0)
    start_sec: float = Field(default=0.0, ge=0.0)
    end_sec: float = Field(default=8.0, gt=0.0)
    timestamp_range: str = ""
    subject_and_action: str = Field(..., min_length=1)
    environment_and_lighting: str = Field(..., min_length=1)
    camera_movement: str = Field(..., min_length=1)
    style: str = Field(..., min_length=1)
    character_seed: Optional[str] = None

    @model_validator(mode="after")
    def sync_timestamps(self) -> ScenePrompt:
        """Populate timestamp_range from start/end seconds or validate ordering."""
        if self.end_sec <= self.start_sec:
            raise ValueError("end_sec must be greater than start_sec.")
        if not self.timestamp_range.strip():
            self.timestamp_range = (
                f"{_format_timestamp(self.start_sec)} - {_format_timestamp(self.end_sec)}"
            )
        else:
            self.timestamp_range = self.timestamp_range.strip()
        return self

    @computed_field
    @property
    def formatted_prompt(self) -> str:
        """Return the prompt formatted as [Subject & Action] + [Environment & Lighting] + [Camera Movement] + [Style]."""
        return (
            f"{self.subject_and_action} + "
            f"{self.environment_and_lighting} + "
            f"{self.camera_movement} + "
            f"{self.style}"
        )


class VisualDirectorOutput(BaseModel):
    """Collection of storyboard scenes generated by the Visual Director node."""

    scenes: list[ScenePrompt] = Field(..., min_length=1)
    aspect_ratio: Literal["16:9", "9:16"] = "16:9"
    character_seeds_used: dict[str, str] = Field(default_factory=dict)
    visual_theme: str = ""

    @model_validator(mode="after")
    def validate_scene_continuity(self) -> VisualDirectorOutput:
        """Ensure scene timestamps do not regress across the storyboard."""
        prev_end = -1.0
        for idx, scene in enumerate(self.scenes):
            if idx > 0 and scene.start_sec < prev_end:
                raise ValueError(
                    f"Scene {idx} start_sec ({scene.start_sec}) overlaps previous scene end ({prev_end})."
                )
            prev_end = scene.end_sec
        return self


class MemoryUpdateResult(BaseModel):
    """Outcome of persisting project logs or user feedback to memory."""

    user_id: str
    job_id: Optional[str] = None
    action: Optional[Literal["approve", "regenerate"]] = None
    memory_updated: bool = True
    updated_preferences: UserMemoryProfile
    log_id: Optional[str] = None
    summary: str = ""
    should_regenerate: bool = False
    new_job_id: Optional[str] = None


class AgentGraphState(TypedDict, total=False):
    """Shared state dictionary passed between LangGraph agent nodes."""

    user_id: str
    job_id: str
    prompt: str
    aspect_ratio: Literal["16:9", "9:16"]
    user_memory: UserMemoryProfile
    similar_projects: list[ProjectMemoryMatch]
    production_brief: Optional[ProductionBrief]
    music_output: Optional[MusicOutput]
    visual_output: Optional[VisualDirectorOutput]
    memory_update_result: Optional[MemoryUpdateResult]
    feedback_action: Optional[Literal["approve", "regenerate"]]
    feedback_text: Optional[str]
    scene_index: Optional[int]
    error: Optional[str]
