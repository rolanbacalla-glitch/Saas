export type AspectRatio = "16:9" | "9:16";

export type JobStatus =
  | "queued"
  | "generating_audio"
  | "generating_video"
  | "stitching"
  | "completed"
  | "failed";

export interface BriefSection {
  section?: string;
  label?: string;
  start_time?: string | number;
  end_time?: string | number;
  timestamp_range?: string;
  description?: string;
  mood?: string;
}

export interface ProductionBrief {
  title?: string;
  bpm?: number;
  musical_arc?: string;
  visual_theme?: string;
  aspect_ratio?: AspectRatio;
  style_tags?: string;
  sections?: BriefSection[];
  [key: string]: unknown;
}

export interface ScenePrompt {
  scene_index?: number;
  timestamp_range?: string;
  start_sec?: number;
  end_sec?: number;
  start_seconds?: number;
  end_seconds?: number;
  subject_and_action?: string;
  environment_and_lighting?: string;
  camera_movement?: string;
  style?: string;
  character_seed?: string;
  formatted_prompt?: string;
  [key: string]: unknown;
}

export interface JobResponse {
  job_id: string;
  status: JobStatus;
  prompt: string;
  aspect_ratio: AspectRatio;
  audio_url: string | null;
  video_url: string | null;
  final_video_url: string | null;
  production_brief: ProductionBrief | null;
  scene_prompts: ScenePrompt[] | null;
  error_message: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface GenerateProjectRequest {
  prompt: string;
  aspect_ratio: AspectRatio;
  user_id?: string;
}

export interface GenerateProjectResponse {
  job_id: string;
  status: JobStatus;
}

export type FeedbackAction = "approve" | "regenerate";

export interface JobFeedbackRequest {
  action: FeedbackAction;
  scene_index?: number;
  feedback_text?: string;
  user_id?: string;
}

export interface CharacterSeedEntry {
  name: string;
  seed: string;
}

export interface NormalisedUserPreferences {
  liked_styles: string[];
  disliked_elements: string[];
  preferred_bpm_range: [number, number];
  preferred_colour_palette: string[];
  character_seeds: CharacterSeedEntry[];
}

export interface MemoryLogEntry {
  id: string;
  prompt: string;
  action?: string;
  feedback?: string;
  summary?: string;
  created_at: string;
  tags?: string[];
}

export interface UserMemoryResponse {
  user_id: string;
  preferences: NormalisedUserPreferences;
  recent_logs: MemoryLogEntry[];
  isFallback: boolean;
}

export interface JobFeedbackResponse {
  job_id: string;
  action: FeedbackAction;
  memory_updated: boolean;
  updated_preferences?: Record<string, unknown> | null;
  new_job_id?: string | null;
}
