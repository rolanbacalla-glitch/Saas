-- Enable required PostgreSQL extensions for vector search and UUID generation
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Automatically keep updated_at timestamps current on row modifications
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Studio user accounts
CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email TEXT NOT NULL UNIQUE,
    display_name TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_users_updated_at
    BEFORE UPDATE ON users
    FOR EACH ROW
    EXECUTE FUNCTION set_updated_at();

-- Asynchronous music and video generation jobs
CREATE TABLE IF NOT EXISTS jobs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    prompt TEXT NOT NULL,
    aspect_ratio TEXT NOT NULL CHECK (aspect_ratio IN ('16:9', '9:16')),
    status TEXT NOT NULL DEFAULT 'queued' CHECK (
        status IN (
            'queued',
            'generating_audio',
            'generating_video',
            'stitching',
            'completed',
            'failed'
        )
    ),
    production_brief JSONB,
    audio_url TEXT,
    video_url TEXT,
    final_video_url TEXT,
    scene_prompts JSONB,
    error_message TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_jobs_user_id ON jobs (user_id);
CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs (status);
CREATE INDEX IF NOT EXISTS idx_jobs_created_at ON jobs (created_at DESC);

CREATE TRIGGER trg_jobs_updated_at
    BEFORE UPDATE ON jobs
    FOR EACH ROW
    EXECUTE FUNCTION set_updated_at();

-- Long-term structured creative preferences per user
CREATE TABLE IF NOT EXISTS user_agent_memory (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    preferences JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TRIGGER trg_user_agent_memory_updated_at
    BEFORE UPDATE ON user_agent_memory
    FOR EACH ROW
    EXECUTE FUNCTION set_updated_at();

-- Semantic episodic memory logs with 1536-dimensional embeddings for cosine retrieval
CREATE TABLE IF NOT EXISTS project_memory_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    job_id UUID REFERENCES jobs(id) ON DELETE SET NULL,
    prompt_summary TEXT NOT NULL,
    feedback_summary TEXT,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    embedding VECTOR(1536),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_project_memory_logs_user_id
    ON project_memory_logs (user_id);

CREATE INDEX IF NOT EXISTS idx_project_memory_logs_embedding
    ON project_memory_logs
    USING hnsw (embedding vector_cosine_ops);

-- Seed the default demo studio user and initial creative memory profile
INSERT INTO users (id, email, display_name)
VALUES (
    '00000000-0000-0000-0000-000000000001',
    'studio@example.com',
    'Demo Studio'
)
ON CONFLICT (id) DO NOTHING;

INSERT INTO user_agent_memory (user_id, preferences)
VALUES (
    '00000000-0000-0000-0000-000000000001',
    '{
        "liked_styles": ["cinematic synthwave", "atmospheric ambient", "anamorphic neon noir"],
        "disliked_elements": ["harsh strobe flashing", "hyperactive jump cuts", "muddy low-end distortion"],
        "preferred_bpm_range": [96, 124],
        "preferred_colour_palette": ["deep indigo", "warm amber", "electric cyan"],
        "character_seeds": {
            "protagonist": "lone synth-courier in a rain-slicked trench coat, subtle rim lighting"
        }
    }'::jsonb
)
ON CONFLICT (user_id) DO NOTHING;
