# AI Music & Video Studio

A full-stack SaaS platform for generating beat-synchronised AI music videos using a multi-agent LangGraph creative pipeline, persistent pgvector agent memory, asynchronous Celery media processing, and a Next.js 15 dark-mode studio interface.

## Architecture

| Service | Technology | Purpose |
| :--- | :--- | :--- |
| `frontend` | Next.js 15 (App Router, Tailwind CSS) | Studio UI, prompt composer, Active Agent Memory drawer, real-time job tracker, and preview player |
| `api` | Python 3.12, FastAPI | REST endpoints (`<2s` response), job creation, status polling, feedback intake, and memory retrieval |
| `worker` | Python 3.12, Celery, FFmpeg, Librosa | Background orchestration for Suno audio, Runway video, beat detection, FFmpeg muxing, and Cloudflare R2 uploads |
| `db` | PostgreSQL 16 + `pgvector` | Relational job state, `user_agent_memory` JSONB preferences, and HNSW vector similarity logs |
| `redis` | Redis 7 (Alpine) | Celery message broker and result backend |

## Prerequisites

- Docker and Docker Compose (v2+)
- Optional for local non-containerised testing: Python 3.12 and Node.js 20+

## Quick Start with Docker Compose

1. Copy the example environment file and populate your API credentials:

   ```bash
   cp .env.example .env
   ```

2. Build and start the full stack:

   ```bash
   docker compose up --build
   ```

3. Open the studio:
   - Frontend: `http://localhost:3000`
   - Backend API docs: `http://localhost:8000/docs`
   - Health check: `http://localhost:8000/health`

## Coolify Deployment

The repository is structured for Docker Compose deployment in Coolify:

1. Create a new **Docker Compose** resource in Coolify pointing to this repository.
2. Configure all environment variables listed in [`.env.example`](.env.example), setting `NEXT_PUBLIC_API_URL` to your public API domain (for example `https://api.yourdomain.co.uk`).
3. Ensure the `pgdata` and `redisdata` named volumes remain attached so PostgreSQL state, `pgvector` embeddings, and Redis queues persist across redeployments.
4. Assign your public domains to `frontend` (port `3000`) and `api` (port `8000`).

## Local Verification

- Validate Compose configuration:

  ```bash
  docker compose config
  ```

- Run backend unit tests:

  ```bash
  cd backend
  pytest
  ```

- Verify the Next.js production build:

  ```bash
  cd frontend
  npm install
  npm run build
  ```

## Key API Endpoints

- `GET /health` — Service health probe
- `POST /api/v1/projects/generate` — Queue a new music and video generation job (`HTTP 202`)
- `GET /api/v1/jobs/{job_id}` — Poll job stage (`queued`, `generating_audio`, `generating_video`, `stitching`, `completed`, `failed`) and outputs
- `POST /api/v1/jobs/{job_id}/feedback` — Submit scene approval or regeneration feedback to update long-term agent memory
- `GET /api/v1/users/{user_id}/memory` — Retrieve stored user preferences and recent semantic memory logs
