"""Application configuration loaded from environment variables."""

from functools import lru_cache
from pathlib import Path
import tempfile
from typing import List

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Runtime settings for the FastAPI API and Celery media worker."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "AI Music & Video Studio API"
    environment: str = "development"

    # Database and broker URLs
    database_url: str = ""
    redis_url: str = "redis://localhost:6379/0"

    # External AI & media providers
    openai_api_key: str = ""
    openrouter_api_key: str = ""
    openrouter_base_url: str = "https://openrouter.ai/api/v1"
    openrouter_llm_model: str = "meta-llama/llama-3.3-70b-instruct:free"
    openrouter_video_model: str = "google/veo-2.0-generate-001"
    video_provider: str = "auto"  # "auto" | "openrouter" | "runway"
    suno_api_key: str = ""
    suno_api_base_url: str = "https://api.sunoapi.org/api/v1"
    runway_api_key: str = ""
    runway_api_base_url: str = "https://api.dev.runwayml.com/v1"
    suno_poll_interval_seconds: float = 5.0
    suno_max_poll_attempts: int = 24
    video_poll_interval_seconds: float = 5.0
    video_max_poll_attempts: int = 36

    # Cloudflare R2 (S3-compatible) object storage
    r2_endpoint: str = ""
    r2_access_key: str = ""
    r2_secret_key: str = ""
    r2_bucket_name: str = "studio-media"
    r2_presigned_expiry_seconds: int = 3600

    # Local processing & CORS
    media_work_dir: str = Field(
        default_factory=lambda: str(Path(tempfile.gettempdir()) / "studio_media")
    )
    cors_origins: List[str] = Field(
        default_factory=lambda: [
            "http://localhost:3000",
            "http://127.0.0.1:3000",
            "*",
        ]
    )
    default_demo_user_id: str = "00000000-0000-0000-0000-000000000001"
    db_connect_timeout_seconds: float = 1.0


@lru_cache
def get_settings() -> Settings:
    """Return cached application settings."""
    return Settings()
