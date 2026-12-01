"""Persistent user and project memory store backed by Postgres + pgvector.

Provides a deterministic offline in-memory fallback whenever ``DATABASE_URL`` is
unset or the database is unreachable, ensuring unit tests and local runs work
without external dependencies.
"""

from __future__ import annotations

import hashlib
import json
import math
import os
import re
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Optional

from app.agents.schemas import ProjectMemoryMatch, UserMemoryProfile

EMBEDDING_DIM = 1536
_TOKEN_RE = re.compile(r"[a-z0-9]+")


def embed_text(text: str, dim: int = EMBEDDING_DIM) -> list[float]:
    """Generate a deterministic, L2-normalised embedding vector for offline similarity search.

    Uses signed feature hashing over word unigrams, word bigrams, and character
    trigrams so semantically overlapping prompts yield high cosine similarity.
    """
    vector = [0.0] * dim
    normalised = text.lower().strip()
    if not normalised:
        vector[0] = 1.0
        return vector

    tokens = _TOKEN_RE.findall(normalised)
    features: list[tuple[str, float]] = []

    for tok in tokens:
        features.append((f"w:{tok}", 2.0))
        if len(tok) >= 3:
            for idx in range(len(tok) - 2):
                features.append((f"c:{tok[idx:idx + 3]}", 0.75))

    for idx in range(len(tokens) - 1):
        features.append((f"b:{tokens[idx]}_{tokens[idx + 1]}", 1.5))

    if not features:
        features.append((f"raw:{normalised}", 1.0))

    for feat, weight in features:
        digest = hashlib.sha256(feat.encode("utf-8")).digest()
        bucket = int.from_bytes(digest[:4], "big") % dim
        sign = 1.0 if (digest[4] & 1) == 0 else -1.0
        vector[bucket] += sign * weight

    norm = math.sqrt(sum(val * val for val in vector))
    if norm <= 1e-12:
        vector[0] = 1.0
        return vector
    return [val / norm for val in vector]


def cosine_similarity(vec_a: list[float], vec_b: list[float]) -> float:
    """Compute cosine similarity clamped to [0.0, 1.0] between two vectors."""
    if len(vec_a) != len(vec_b) or not vec_a:
        return 0.0
    dot = sum(a * b for a, b in zip(vec_a, vec_b))
    norm_a = math.sqrt(sum(a * a for a in vec_a))
    norm_b = math.sqrt(sum(b * b for b in vec_b))
    if norm_a <= 1e-12 or norm_b <= 1e-12:
        return 0.0
    raw = dot / (norm_a * norm_b)
    return max(0.0, min(1.0, raw))


def _format_pgvector(vector: list[float]) -> str:
    """Serialise a float list into pgvector textual syntax ``[v1,v2,...]``."""
    return "[" + ",".join(f"{val:.8f}" for val in vector) + "]"


@dataclass
class _InMemoryLogRecord:
    """Internal in-memory representation of a ``project_memory_logs`` row."""

    id: str
    user_id: str
    job_id: Optional[str]
    prompt: str
    summary: str
    feedback: Optional[str]
    embedding: list[float]
    metadata: dict[str, Any] = field(default_factory=dict)
    created_at: datetime = field(default_factory=lambda: datetime.now(timezone.utc))


class MemoryStore:
    """Read/write interface for ``user_agent_memory`` and ``project_memory_logs``.

    When ``database_url`` is omitted (or ``use_memory_fallback`` is active), all
    operations run deterministically in memory.
    """

    def __init__(
        self,
        database_url: Optional[str] = None,
        *,
        use_openai_embeddings: bool = False,
        allow_fallback: bool = True,
    ) -> None:
        self.database_url = (
            database_url if database_url is not None else os.getenv("DATABASE_URL", "")
        ).strip()
        self.use_openai_embeddings = use_openai_embeddings
        self.allow_fallback = allow_fallback
        self._profiles: dict[str, UserMemoryProfile] = {}
        self._logs: list[_InMemoryLogRecord] = []

    @property
    def is_postgres_configured(self) -> bool:
        """Return True when a Postgres connection string is configured."""
        return bool(self.database_url)

    def _connect(self) -> Any:
        """Open a synchronous Postgres connection using psycopg (v3) or psycopg2."""
        if not self.database_url:
            raise RuntimeError("DATABASE_URL is not configured.")

        try:
            import psycopg  # type: ignore

            return psycopg.connect(self.database_url, connect_timeout=2)
        except ImportError:
            pass

        try:
            import psycopg2  # type: ignore

            return psycopg2.connect(self.database_url, connect_timeout=2)
        except ImportError as exc:
            raise RuntimeError(
                "Neither psycopg nor psycopg2 is installed for Postgres access."
            ) from exc

    def compute_embedding(self, text: str) -> list[float]:
        """Compute a 1536-dimensional embedding vector, falling back offline."""
        if self.use_openai_embeddings and os.getenv("OPENAI_API_KEY"):
            try:
                import openai  # type: ignore

                client = openai.OpenAI()
                response = client.embeddings.create(
                    model="text-embedding-3-small",
                    input=text,
                )
                vec = list(response.data[0].embedding)
                if len(vec) == EMBEDDING_DIM:
                    return vec
            except Exception:
                # Fall back deterministically if the external embedding API fails.
                pass
        return embed_text(text, dim=EMBEDDING_DIM)

    def get_user_memory(self, user_id: str) -> UserMemoryProfile:
        """Fetch a user's long-term preferences from Postgres or in-memory store."""
        if self.is_postgres_configured:
            try:
                with self._connect() as conn:
                    with conn.cursor() as cur:
                        cur.execute(
                            "SELECT preferences FROM user_agent_memory WHERE user_id = %s",
                            (user_id,),
                        )
                        row = cur.fetchone()
                if row and row[0] is not None:
                    payload = row[0] if isinstance(row[0], dict) else json.loads(row[0])
                    profile = UserMemoryProfile.model_validate(payload)
                    self._profiles[user_id] = profile
                    return profile.model_copy(deep=True)
                return self._profiles.get(user_id, UserMemoryProfile()).model_copy(deep=True)
            except Exception:
                if not self.allow_fallback:
                    raise

        return self._profiles.get(user_id, UserMemoryProfile()).model_copy(deep=True)

    def upsert_user_memory(
        self,
        user_id: str,
        profile: UserMemoryProfile,
    ) -> UserMemoryProfile:
        """Persist updated user preferences into ``user_agent_memory``."""
        validated = UserMemoryProfile.model_validate(profile.model_dump())
        payload_json = json.dumps(validated.model_dump(mode="json"))

        if self.is_postgres_configured:
            try:
                with self._connect() as conn:
                    with conn.cursor() as cur:
                        cur.execute(
                            """
                            INSERT INTO user_agent_memory (user_id, preferences)
                            VALUES (%s, %s::jsonb)
                            ON CONFLICT (user_id)
                            DO UPDATE SET preferences = EXCLUDED.preferences
                            """,
                            (user_id, payload_json),
                        )
                    conn.commit()
            except Exception:
                if not self.allow_fallback:
                    raise

        self._profiles[user_id] = validated.model_copy(deep=True)
        return validated

    def log_project_memory(
        self,
        user_id: str,
        prompt: str,
        summary: str,
        *,
        job_id: Optional[str] = None,
        feedback: Optional[str] = None,
        metadata: Optional[dict[str, Any]] = None,
        embedding: Optional[list[float]] = None,
    ) -> ProjectMemoryMatch:
        """Store a project memory entry with its 1536-dim embedding vector."""
        embed_source = f"{prompt}\n{summary}\n{feedback or ''}".strip()
        vector = embedding if embedding is not None else self.compute_embedding(embed_source)
        if len(vector) != EMBEDDING_DIM:
            raise ValueError(
                f"Expected {EMBEDDING_DIM}-dimensional embedding, received {len(vector)}."
            )

        record_id = str(uuid.uuid4())
        now = datetime.now(timezone.utc)
        meta = dict(metadata or {})

        if self.is_postgres_configured:
            vec_literal = _format_pgvector(vector)
            pg_job_id: Optional[str] = None
            if job_id:
                try:
                    pg_job_id = str(uuid.UUID(str(job_id)))
                except (ValueError, TypeError):
                    pg_job_id = None
            prompt_summary = f"{prompt}\n{summary}".strip() if summary else prompt
            meta_payload = json.dumps({**meta, "raw_prompt": prompt, "summary": summary})
            try:
                with self._connect() as conn:
                    with conn.cursor() as cur:
                        cur.execute(
                            """
                            INSERT INTO project_memory_logs
                                (id, user_id, job_id, prompt_summary, feedback_summary, metadata, embedding)
                            VALUES
                                (%s, %s, %s, %s, %s, %s::jsonb, %s::vector)
                            """,
                            (
                                record_id,
                                user_id,
                                pg_job_id,
                                prompt_summary,
                                feedback,
                                meta_payload,
                                vec_literal,
                            ),
                        )
                    conn.commit()
            except Exception:
                if not self.allow_fallback:
                    raise

        record = _InMemoryLogRecord(
            id=record_id,
            user_id=user_id,
            job_id=job_id,
            prompt=prompt,
            summary=summary,
            feedback=feedback,
            embedding=list(vector),
            metadata=meta,
            created_at=now,
        )
        self._logs.append(record)

        return ProjectMemoryMatch(
            id=record.id,
            user_id=record.user_id,
            job_id=record.job_id,
            prompt=record.prompt,
            summary=record.summary,
            feedback=record.feedback,
            similarity=1.0,
            metadata=dict(record.metadata),
            created_at=record.created_at,
        )

    def search_similar_projects(
        self,
        user_id: str,
        query_text: str,
        limit: int = 5,
        *,
        query_embedding: Optional[list[float]] = None,
    ) -> list[ProjectMemoryMatch]:
        """Return top-k similar past projects using pgvector cosine distance ``<=>``."""
        if limit <= 0:
            return []

        vector = (
            query_embedding
            if query_embedding is not None
            else self.compute_embedding(query_text)
        )
        if len(vector) != EMBEDDING_DIM:
            raise ValueError(
                f"Expected {EMBEDDING_DIM}-dimensional query embedding, received {len(vector)}."
            )

        if self.is_postgres_configured:
            vec_literal = _format_pgvector(vector)
            try:
                with self._connect() as conn:
                    with conn.cursor() as cur:
                        cur.execute(
                            """
                            SELECT
                                id::text,
                                user_id::text,
                                job_id::text,
                                prompt_summary,
                                feedback_summary,
                                metadata,
                                GREATEST(0.0, LEAST(1.0, 1.0 - (embedding <=> %s::vector))) AS similarity,
                                created_at
                            FROM project_memory_logs
                            WHERE user_id = %s
                            ORDER BY embedding <=> %s::vector ASC
                            LIMIT %s
                            """,
                            (vec_literal, user_id, vec_literal, limit),
                        )
                        rows = cur.fetchall()
                matches: list[ProjectMemoryMatch] = []
                for row in rows:
                    meta_obj = row[5] if isinstance(row[5], dict) else (json.loads(row[5]) if row[5] else {})
                    prompt_val = meta_obj.get("raw_prompt") or row[3] or ""
                    summary_val = meta_obj.get("summary") or row[3] or ""
                    matches.append(
                        ProjectMemoryMatch(
                            id=row[0],
                            user_id=row[1],
                            job_id=row[2],
                            prompt=prompt_val,
                            summary=summary_val,
                            feedback=row[4],
                            similarity=float(row[6] or 0.0),
                            metadata=meta_obj,
                            created_at=row[7] or datetime.now(timezone.utc),
                        )
                    )
                return matches
            except Exception:
                if not self.allow_fallback:
                    raise

        scored: list[tuple[float, _InMemoryLogRecord]] = []
        for record in self._logs:
            if record.user_id != user_id:
                continue
            sim = cosine_similarity(vector, record.embedding)
            scored.append((sim, record))

        scored.sort(key=lambda pair: (pair[0], pair[1].created_at), reverse=True)
        return [
            ProjectMemoryMatch(
                id=record.id,
                user_id=record.user_id,
                job_id=record.job_id,
                prompt=record.prompt,
                summary=record.summary,
                feedback=record.feedback,
                similarity=sim,
                metadata=dict(record.metadata),
                created_at=record.created_at,
            )
            for sim, record in scored[:limit]
        ]

    def get_recent_logs(self, user_id: str, limit: int = 10) -> list[ProjectMemoryMatch]:
        """Return the most recent project memory logs for a user."""
        if limit <= 0:
            return []

        if self.is_postgres_configured:
            try:
                with self._connect() as conn:
                    with conn.cursor() as cur:
                        cur.execute(
                            """
                            SELECT
                                id::text,
                                user_id::text,
                                job_id::text,
                                prompt_summary,
                                feedback_summary,
                                metadata,
                                created_at
                            FROM project_memory_logs
                            WHERE user_id = %s
                            ORDER BY created_at DESC
                            LIMIT %s
                            """,
                            (user_id, limit),
                        )
                        rows = cur.fetchall()
                logs: list[ProjectMemoryMatch] = []
                for row in rows:
                    meta_obj = row[5] if isinstance(row[5], dict) else (json.loads(row[5]) if row[5] else {})
                    prompt_val = meta_obj.get("raw_prompt") or row[3] or ""
                    summary_val = meta_obj.get("summary") or row[3] or ""
                    logs.append(
                        ProjectMemoryMatch(
                            id=row[0],
                            user_id=row[1],
                            job_id=row[2],
                            prompt=prompt_val,
                            summary=summary_val,
                            feedback=row[4],
                            similarity=1.0,
                            metadata=meta_obj,
                            created_at=row[6] or datetime.now(timezone.utc),
                        )
                    )
                return logs
            except Exception:
                if not self.allow_fallback:
                    raise

        user_logs = [rec for rec in self._logs if rec.user_id == user_id]
        user_logs.sort(key=lambda rec: rec.created_at, reverse=True)
        return [
            ProjectMemoryMatch(
                id=rec.id,
                user_id=rec.user_id,
                job_id=rec.job_id,
                prompt=rec.prompt,
                summary=rec.summary,
                feedback=rec.feedback,
                similarity=1.0,
                metadata=dict(rec.metadata),
                created_at=rec.created_at,
            )
            for rec in user_logs[:limit]
        ]
