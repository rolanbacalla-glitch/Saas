"""Database persistence layer with PostgreSQL + pgvector support and in-memory fallback."""

from __future__ import annotations

import copy
import json
import logging
import threading
import uuid
from datetime import datetime, timezone
from typing import Any, Optional

from app.config import get_settings

logger = logging.getLogger(__name__)

VALID_JOB_STATUSES = (
    "queued",
    "generating_audio",
    "generating_video",
    "stitching",
    "completed",
    "failed",
)

VALID_ASPECT_RATIOS = ("16:9", "9:16")

DEFAULT_USER_PREFERENCES: dict[str, Any] = {
    "liked_styles": ["cinematic synthwave", "anamorphic neon", "ambient electronic"],
    "disliked_elements": ["harsh strobes", "shaky handheld"],
    "preferred_bpm_range": [96, 128],
    "preferred_colour_palette": ["deep indigo", "electric cyan", "warm amber"],
    "character_seeds": {"protagonist": "seed-aurora-42"},
}


def _utc_now_iso() -> str:
    """Return the current UTC timestamp formatted as an ISO-8601 string."""
    return datetime.now(timezone.utc).isoformat()


def _normalise_uuid(value: Optional[str], default: str) -> str:
    """Return a valid UUID string, falling back to the supplied default when omitted or non-UUID."""
    if not value:
        return default
    try:
        return str(uuid.UUID(str(value)))
    except (ValueError, TypeError):
        return default


def _serialise_timestamp(value: Any) -> str:
    """Convert a datetime or string timestamp into an ISO-8601 string."""
    if isinstance(value, datetime):
        if value.tzinfo is None:
            value = value.replace(tzinfo=timezone.utc)
        return value.isoformat()
    if value is None:
        return _utc_now_iso()
    return str(value)


def _import_pg_driver() -> tuple[Any, str] | tuple[None, None]:
    """Import psycopg (v3) or psycopg2 if available in the active Python environment."""
    try:
        import psycopg  # type: ignore

        return psycopg, "psycopg"
    except ImportError:
        pass
    try:
        import psycopg2  # type: ignore

        return psycopg2, "psycopg2"
    except ImportError:
        return None, None


class JobRepository:
    """Repository managing jobs and user agent memory across Postgres and in-memory fallback."""

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._jobs: dict[str, dict[str, Any]] = {}
        self._user_memory: dict[str, dict[str, Any]] = {}
        self._memory_logs: dict[str, list[dict[str, Any]]] = {}
        self._seed_demo_memory()

    def _seed_demo_memory(self) -> None:
        """Populate initial demo preferences and sample logs for offline development."""
        settings = get_settings()
        demo_uid = settings.default_demo_user_id
        if demo_uid not in self._user_memory:
            self._user_memory[demo_uid] = copy.deepcopy(DEFAULT_USER_PREFERENCES)
        if demo_uid not in self._memory_logs:
            self._memory_logs[demo_uid] = [
                {
                    "id": "00000000-0000-0000-0000-000000000101",
                    "user_id": demo_uid,
                    "summary": "Approved neon rain cityscape sequence at 112 BPM with warm amber highlights.",
                    "feedback_action": "approve",
                    "created_at": _utc_now_iso(),
                }
            ]

    def reset_in_memory(self) -> None:
        """Clear in-memory state and re-seed demo memory (intended for automated tests)."""
        with self._lock:
            self._jobs.clear()
            self._user_memory.clear()
            self._memory_logs.clear()
            self._seed_demo_memory()

    def _get_pg_connection(self) -> Any | None:
        """Open a short-timeout Postgres connection if configured and reachable; otherwise return None."""
        settings = get_settings()
        dsn = (settings.database_url or "").strip()
        if not dsn:
            return None

        driver, driver_name = _import_pg_driver()
        if driver is None:
            return None

        timeout_secs = max(1, int(round(settings.db_connect_timeout_seconds)))
        try:
            if driver_name == "psycopg":
                return driver.connect(dsn, connect_timeout=timeout_secs)
            return driver.connect(dsn, connect_timeout=timeout_secs)
        except Exception as exc:  # pragma: no cover - exercised when DB offline
            logger.debug("Postgres unavailable, falling back to in-memory store: %s", exc)
            return None

    def is_postgres_available(self) -> bool:
        """Return True when Postgres is configured and accepts connections within the timeout."""
        conn = self._get_pg_connection()
        if conn is None:
            return False
        try:
            conn.close()
        except Exception:
            pass
        return True

    def create_job(
        self,
        prompt: str,
        aspect_ratio: str = "16:9",
        user_id: Optional[str] = None,
    ) -> dict[str, Any]:
        """Create a new queued job in Postgres or in-memory fallback and return its full record."""
        if aspect_ratio not in VALID_ASPECT_RATIOS:
            raise ValueError(f"Unsupported aspect ratio: {aspect_ratio}")

        settings = get_settings()
        job_id = str(uuid.uuid4())
        resolved_user_id = _normalise_uuid(user_id, settings.default_demo_user_id)
        now = _utc_now_iso()

        record: dict[str, Any] = {
            "job_id": job_id,
            "user_id": resolved_user_id,
            "prompt": prompt,
            "aspect_ratio": aspect_ratio,
            "status": "queued",
            "production_brief": None,
            "audio_url": None,
            "video_url": None,
            "final_video_url": None,
            "scene_prompts": None,
            "error_message": None,
            "created_at": now,
            "updated_at": now,
        }

        conn = self._get_pg_connection()
        if conn is not None:
            try:
                with conn:
                    with conn.cursor() as cur:
                        # Ensure user exists before inserting job if users table has a foreign key.
                        cur.execute(
                            """
                            INSERT INTO users (id, email)
                            VALUES (%s, %s)
                            ON CONFLICT (id) DO NOTHING
                            """,
                            (resolved_user_id, f"user-{resolved_user_id}@example.com"),
                        )
                        cur.execute(
                            """
                            INSERT INTO jobs (
                                id, user_id, prompt, aspect_ratio, status,
                                production_brief, audio_url, video_url, final_video_url,
                                scene_prompts, error_message, created_at, updated_at
                            )
                            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, NOW(), NOW())
                            RETURNING created_at, updated_at
                            """,
                            (
                                job_id,
                                resolved_user_id,
                                prompt,
                                aspect_ratio,
                                "queued",
                                None,
                                None,
                                None,
                                None,
                                None,
                                None,
                            ),
                        )
                        row = cur.fetchone()
                        if row:
                            record["created_at"] = _serialise_timestamp(row[0])
                            record["updated_at"] = _serialise_timestamp(row[1])
                with self._lock:
                    self._jobs[job_id] = copy.deepcopy(record)
                return record
            except Exception as exc:
                logger.warning("Postgres create_job failed, using in-memory fallback: %s", exc)
            finally:
                try:
                    conn.close()
                except Exception:
                    pass

        with self._lock:
            self._jobs[job_id] = copy.deepcopy(record)
        return record

    def get_job(self, job_id: str) -> Optional[dict[str, Any]]:
        """Fetch a job record by ID from Postgres or in-memory fallback."""
        conn = self._get_pg_connection()
        if conn is not None:
            try:
                with conn.cursor() as cur:
                    cur.execute(
                        """
                        SELECT
                            id::text, user_id::text, prompt, aspect_ratio, status,
                            production_brief, audio_url, video_url, final_video_url,
                            scene_prompts, error_message, created_at, updated_at
                        FROM jobs
                        WHERE id::text = %s
                        """,
                        (job_id,),
                    )
                    row = cur.fetchone()
                    if row is not None:
                        record = {
                            "job_id": row[0],
                            "user_id": row[1],
                            "prompt": row[2],
                            "aspect_ratio": row[3],
                            "status": row[4],
                            "production_brief": row[5],
                            "audio_url": row[6],
                            "video_url": row[7],
                            "final_video_url": row[8],
                            "scene_prompts": row[9],
                            "error_message": row[10],
                            "created_at": _serialise_timestamp(row[11]),
                            "updated_at": _serialise_timestamp(row[12]),
                        }
                        with self._lock:
                            self._jobs[job_id] = copy.deepcopy(record)
                        return record
            except Exception as exc:
                logger.warning("Postgres get_job failed, checking in-memory store: %s", exc)
            finally:
                try:
                    conn.close()
                except Exception:
                    pass

        with self._lock:
            found = self._jobs.get(job_id)
            return copy.deepcopy(found) if found is not None else None

    def update_job(self, job_id: str, **fields: Any) -> Optional[dict[str, Any]]:
        """Update mutable fields on a job record and persist to Postgres and in-memory cache."""
        allowed_fields = {
            "status",
            "production_brief",
            "audio_url",
            "video_url",
            "final_video_url",
            "scene_prompts",
            "error_message",
        }
        updates = {k: v for k, v in fields.items() if k in allowed_fields}
        if "status" in updates and updates["status"] not in VALID_JOB_STATUSES:
            raise ValueError(f"Unsupported job status: {updates['status']}")

        now = _utc_now_iso()
        conn = self._get_pg_connection()
        if conn is not None and updates:
            try:
                set_clauses: list[str] = []
                params: list[Any] = []
                for key, value in updates.items():
                    if key in ("production_brief", "scene_prompts") and value is not None:
                        set_clauses.append(f"{key} = %s::jsonb")
                        params.append(json.dumps(value))
                    else:
                        set_clauses.append(f"{key} = %s")
                        params.append(value)
                set_clauses.append("updated_at = NOW()")
                params.append(job_id)

                with conn:
                    with conn.cursor() as cur:
                        cur.execute(
                            f"""
                            UPDATE jobs
                            SET {", ".join(set_clauses)}
                            WHERE id::text = %s
                            RETURNING
                                id::text, user_id::text, prompt, aspect_ratio, status,
                                production_brief, audio_url, video_url, final_video_url,
                                scene_prompts, error_message, created_at, updated_at
                            """,
                            tuple(params),
                        )
                        row = cur.fetchone()
                        if row is not None:
                            record = {
                                "job_id": row[0],
                                "user_id": row[1],
                                "prompt": row[2],
                                "aspect_ratio": row[3],
                                "status": row[4],
                                "production_brief": row[5],
                                "audio_url": row[6],
                                "video_url": row[7],
                                "final_video_url": row[8],
                                "scene_prompts": row[9],
                                "error_message": row[10],
                                "created_at": _serialise_timestamp(row[11]),
                                "updated_at": _serialise_timestamp(row[12]),
                            }
                            with self._lock:
                                self._jobs[job_id] = copy.deepcopy(record)
                            return record
            except Exception as exc:
                logger.warning("Postgres update_job failed, updating in-memory store: %s", exc)
            finally:
                try:
                    conn.close()
                except Exception:
                    pass

        with self._lock:
            existing = self._jobs.get(job_id)
            if existing is None:
                return None
            existing.update(updates)
            existing["updated_at"] = now
            return copy.deepcopy(existing)

    def get_user_memory(self, user_id: str) -> dict[str, Any]:
        """Return `{user_id, preferences, recent_logs}` from Postgres or fallback memory."""
        settings = get_settings()
        resolved_uid = _normalise_uuid(user_id, settings.default_demo_user_id)

        conn = self._get_pg_connection()
        if conn is not None:
            try:
                preferences: Optional[dict[str, Any]] = None
                recent_logs: list[dict[str, Any]] = []
                with conn.cursor() as cur:
                    cur.execute(
                        "SELECT preferences FROM user_agent_memory WHERE user_id::text = %s",
                        (resolved_uid,),
                    )
                    pref_row = cur.fetchone()
                    if pref_row and isinstance(pref_row[0], dict):
                        preferences = pref_row[0]

                    try:
                        cur.execute(
                            """
                            SELECT (to_jsonb(t) - 'embedding') AS log_entry
                            FROM project_memory_logs AS t
                            WHERE user_id::text = %s
                            ORDER BY created_at DESC
                            LIMIT 20
                            """,
                            (resolved_uid,),
                        )
                    except Exception:
                        conn.rollback()
                        cur.execute(
                            """
                            SELECT (to_jsonb(t) - 'embedding') AS log_entry
                            FROM project_memory_logs AS t
                            WHERE user_id::text = %s
                            LIMIT 20
                            """,
                            (resolved_uid,),
                        )
                    recent_logs = [
                        r[0] for r in cur.fetchall() if r and isinstance(r[0], dict)
                    ]

                if preferences is not None or recent_logs:
                    merged_prefs = copy.deepcopy(DEFAULT_USER_PREFERENCES)
                    if preferences:
                        merged_prefs.update(preferences)
                    return {
                        "user_id": user_id,
                        "preferences": merged_prefs,
                        "recent_logs": recent_logs,
                    }
            except Exception as exc:
                logger.warning("Postgres get_user_memory failed, using fallback: %s", exc)
            finally:
                try:
                    conn.close()
                except Exception:
                    pass

        with self._lock:
            prefs = self._user_memory.get(user_id) or self._user_memory.get(resolved_uid)
            if prefs is None:
                prefs = copy.deepcopy(DEFAULT_USER_PREFERENCES)
            logs = self._memory_logs.get(user_id) or self._memory_logs.get(resolved_uid) or []
            return {
                "user_id": user_id,
                "preferences": copy.deepcopy(prefs),
                "recent_logs": copy.deepcopy(logs),
            }

    def update_user_memory(
        self,
        user_id: str,
        preferences: dict[str, Any],
        log_entry: Optional[dict[str, Any]] = None,
    ) -> dict[str, Any]:
        """Persist updated user preferences in Postgres and in-memory fallback."""
        settings = get_settings()
        resolved_uid = _normalise_uuid(user_id, settings.default_demo_user_id)

        conn = self._get_pg_connection()
        if conn is not None:
            try:
                with conn:
                    with conn.cursor() as cur:
                        cur.execute(
                            """
                            INSERT INTO users (id, email)
                            VALUES (%s, %s)
                            ON CONFLICT (id) DO NOTHING
                            """,
                            (resolved_uid, f"user-{resolved_uid}@example.com"),
                        )
                        cur.execute(
                            """
                            INSERT INTO user_agent_memory (user_id, preferences)
                            VALUES (%s, %s::jsonb)
                            ON CONFLICT (user_id)
                            DO UPDATE SET preferences = EXCLUDED.preferences
                            """,
                            (resolved_uid, json.dumps(preferences)),
                        )
            except Exception as exc:
                logger.warning("Postgres update_user_memory failed, using in-memory store: %s", exc)
            finally:
                try:
                    conn.close()
                except Exception:
                    pass

        with self._lock:
            self._user_memory[user_id] = copy.deepcopy(preferences)
            self._user_memory[resolved_uid] = copy.deepcopy(preferences)
            if log_entry is not None:
                self._memory_logs.setdefault(user_id, []).insert(0, copy.deepcopy(log_entry))
                if resolved_uid != user_id:
                    self._memory_logs.setdefault(resolved_uid, []).insert(0, copy.deepcopy(log_entry))
        return copy.deepcopy(preferences)


_repository = JobRepository()


def get_repository() -> JobRepository:
    """Return the singleton JobRepository instance."""
    return _repository
