import type {
  AspectRatio,
  CharacterSeedEntry,
  GenerateProjectRequest,
  GenerateProjectResponse,
  JobFeedbackRequest,
  JobFeedbackResponse,
  JobResponse,
  MemoryLogEntry,
  NormalisedUserPreferences,
  UserMemoryResponse,
} from "@/types/studio";

export const DEMO_USER_ID = "00000000-0000-0000-0000-000000000001";

export const API_BASE_URL = (
  process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000"
).replace(/\/+$/, "");

export const FALLBACK_MEMORY: UserMemoryResponse = {
  user_id: DEMO_USER_ID,
  isFallback: true,
  preferences: {
    liked_styles: [
      "Neo-noir synthwave",
      "Anamorphic rain reflections",
      "Analogue tape warmth",
      "Slow dolly tracking shots",
    ],
    disliked_elements: [
      "Harsh strobe flashing",
      "Over-saturated neon green",
      "Abrupt hard cuts on off-beats",
    ],
    preferred_bpm_range: [92, 118],
    preferred_colour_palette: [
      "#0B1026",
      "#5B21B6",
      "#0891B2",
      "#F59E0B",
      "#1E1B4B",
    ],
    character_seeds: [
      { name: "Mira (Protagonist)", seed: "seed-mira-8841-noir" },
      { name: "Kael (Synth Performer)", seed: "seed-kael-3029-chrome" },
    ],
  },
  recent_logs: [
    {
      id: "log-fallback-01",
      prompt: "Rain-soaked London rooftop performance at midnight with warm brass synths",
      action: "approve",
      summary: "Approved full cut; reinforced slow anamorphic pan and 104 BPM groove.",
      created_at: "2026-12-01T08:42:00Z",
      tags: ["104 BPM", "16:9", "Approved"],
    },
    {
      id: "log-fallback-02",
      prompt: "Vertical cyberpunk alleyway chase synced to pulsing bassline",
      action: "regenerate",
      feedback: "Reduced strobe intensity in Scene 2; kept amber sodium streetlights.",
      summary: "Updated disliked elements to suppress rapid strobes and green cast.",
      created_at: "2026-11-30T21:15:00Z",
      tags: ["116 BPM", "9:16", "Scene 2 Refined"],
    },
    {
      id: "log-fallback-03",
      prompt: "Minimalist studio vocal session with tungsten backlighting",
      action: "approve",
      summary: "Saved character seed for Mira across warm tungsten lighting setups.",
      created_at: "2026-11-29T17:05:00Z",
      tags: ["94 BPM", "16:9", "Seed Locked"],
    },
  ],
};

function normaliseBpmRange(raw: unknown): [number, number] {
  if (Array.isArray(raw) && raw.length >= 2) {
    const min = Number(raw[0]);
    const max = Number(raw[1]);
    if (!Number.isNaN(min) && !Number.isNaN(max)) {
      return [min, max];
    }
  }
  if (raw && typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    const min = Number(obj.min ?? obj.low ?? 90);
    const max = Number(obj.max ?? obj.high ?? 120);
    if (!Number.isNaN(min) && !Number.isNaN(max)) {
      return [min, max];
    }
  }
  if (typeof raw === "string") {
    const matches = raw.match(/\d+/g);
    if (matches && matches.length >= 2) {
      return [Number(matches[0]), Number(matches[1])];
    }
  }
  return [92, 118];
}

function normaliseCharacterSeeds(raw: unknown): CharacterSeedEntry[] {
  if (Array.isArray(raw)) {
    return raw.map((item, idx) => {
      if (typeof item === "string") {
        return { name: `Character ${idx + 1}`, seed: item };
      }
      if (item && typeof item === "object") {
        const obj = item as Record<string, unknown>;
        return {
          name: String(obj.name ?? obj.character ?? `Character ${idx + 1}`),
          seed: String(obj.seed ?? obj.id ?? "default-seed"),
        };
      }
      return { name: `Character ${idx + 1}`, seed: String(item) };
    });
  }
  if (raw && typeof raw === "object") {
    return Object.entries(raw as Record<string, unknown>).map(([name, seed]) => ({
      name,
      seed: String(seed),
    }));
  }
  return [];
}

function normaliseStringArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((item) => String(item)).filter(Boolean);
}

export function normalisePreferences(
  raw: Record<string, unknown> | undefined | null
): NormalisedUserPreferences {
  if (!raw) return FALLBACK_MEMORY.preferences;

  const paletteRaw =
    raw.preferred_colour_palette ?? raw.preferred_color_palette ?? [];

  return {
    liked_styles: normaliseStringArray(raw.liked_styles),
    disliked_elements: normaliseStringArray(raw.disliked_elements),
    preferred_bpm_range: normaliseBpmRange(raw.preferred_bpm_range),
    preferred_colour_palette: normaliseStringArray(paletteRaw),
    character_seeds: normaliseCharacterSeeds(raw.character_seeds),
  };
}

function normaliseLogs(raw: unknown): MemoryLogEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((item, idx) => {
    const obj = (item && typeof item === "object"
      ? item
      : {}) as Record<string, unknown>;
    return {
      id: String(obj.id ?? obj.job_id ?? `log-${idx}`),
      prompt: String(
        obj.prompt ?? obj.prompt_summary ?? obj.project_prompt ?? "Untitled session"
      ),
      action:
        obj.action ?? obj.feedback_action
          ? String(obj.action ?? obj.feedback_action)
          : undefined,
      feedback:
        obj.feedback ?? obj.feedback_text ?? obj.feedback_summary
          ? String(obj.feedback ?? obj.feedback_text ?? obj.feedback_summary)
          : undefined,
      summary:
        obj.summary ?? obj.notes ?? obj.feedback_summary
          ? String(obj.summary ?? obj.notes ?? obj.feedback_summary)
          : undefined,
      created_at: String(obj.created_at ?? new Date().toISOString()),
      tags: Array.isArray(obj.tags) ? obj.tags.map(String) : undefined,
    };
  });
}

export async function generateProject(
  payload: GenerateProjectRequest
): Promise<GenerateProjectResponse> {
  const response = await fetch(`${API_BASE_URL}/api/v1/projects/generate`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      prompt: payload.prompt,
      aspect_ratio: payload.aspect_ratio,
      user_id: payload.user_id || DEMO_USER_ID,
    }),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(
      `Failed to start generation (${response.status}): ${detail || response.statusText}`
    );
  }

  return (await response.json()) as GenerateProjectResponse;
}

export async function fetchJobStatus(jobId: string): Promise<JobResponse> {
  const response = await fetch(`${API_BASE_URL}/api/v1/jobs/${jobId}`, {
    method: "GET",
    cache: "no-store",
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(
      `Unable to retrieve job status (${response.status}): ${detail || response.statusText}`
    );
  }

  const data = (await response.json()) as Record<string, unknown>;
  const rawScenes = data.scene_prompts;
  let scenePrompts: JobResponse["scene_prompts"] = null;
  if (Array.isArray(rawScenes)) {
    scenePrompts = rawScenes as JobResponse["scene_prompts"];
  } else if (
    rawScenes &&
    typeof rawScenes === "object" &&
    Array.isArray((rawScenes as Record<string, unknown>).scenes)
  ) {
    scenePrompts = (rawScenes as Record<string, unknown>)
      .scenes as JobResponse["scene_prompts"];
  }

  return {
    job_id: String(data.job_id ?? data.id ?? jobId),
    status: (data.status as JobResponse["status"]) ?? "queued",
    prompt: String(data.prompt ?? ""),
    aspect_ratio: (data.aspect_ratio as AspectRatio) ?? "16:9",
    audio_url: data.audio_url ? String(data.audio_url) : null,
    video_url: data.video_url ? String(data.video_url) : null,
    final_video_url: data.final_video_url ? String(data.final_video_url) : null,
    production_brief: (data.production_brief as JobResponse["production_brief"]) ?? null,
    scene_prompts: scenePrompts,
    error_message: data.error_message ? String(data.error_message) : null,
    created_at: data.created_at ? String(data.created_at) : undefined,
    updated_at: data.updated_at ? String(data.updated_at) : undefined,
  };
}

export async function submitJobFeedback(
  jobId: string,
  payload: JobFeedbackRequest
): Promise<JobFeedbackResponse> {
  const response = await fetch(`${API_BASE_URL}/api/v1/jobs/${jobId}/feedback`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      action: payload.action,
      scene_index: payload.scene_index,
      feedback_text: payload.feedback_text,
      user_id: payload.user_id || DEMO_USER_ID,
    }),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(
      `Failed to submit feedback (${response.status}): ${detail || response.statusText}`
    );
  }

  return (await response.json()) as JobFeedbackResponse;
}

export async function fetchUserMemory(
  userId: string = DEMO_USER_ID
): Promise<UserMemoryResponse> {
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 3500);

    const response = await fetch(
      `${API_BASE_URL}/api/v1/users/${userId}/memory`,
      {
        method: "GET",
        cache: "no-store",
        signal: controller.signal,
      }
    );
    clearTimeout(timeoutId);

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const data = (await response.json()) as Record<string, unknown>;
    return {
      user_id: String(data.user_id ?? userId),
      preferences: normalisePreferences(
        data.preferences as Record<string, unknown> | undefined
      ),
      recent_logs: normaliseLogs(data.recent_logs),
      isFallback: false,
    };
  } catch {
    return FALLBACK_MEMORY;
  }
}
