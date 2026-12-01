"use client";

import React, { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Film,
  Layers,
  Loader2,
  Music,
  Radio,
  Sparkles,
} from "lucide-react";
import type { JobResponse, JobStatus } from "@/types/studio";

interface JobProgressTrackerProps {
  job: JobResponse | null;
  isPolling: boolean;
  isSimulatingOffline?: boolean;
}

const PIPELINE_STAGES: Array<{
  key: JobStatus;
  label: string;
  description: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    key: "queued",
    label: "Queued",
    description: "Creative brief queued",
    Icon: Clock,
  },
  {
    key: "generating_audio",
    label: "Generating Audio",
    description: "Suno track & beat map",
    Icon: Music,
  },
  {
    key: "generating_video",
    label: "Generating Video",
    description: "Runway scene synthesis",
    Icon: Film,
  },
  {
    key: "stitching",
    label: "Stitching",
    description: "Beat-synced FFmpeg mux",
    Icon: Layers,
  },
  {
    key: "completed",
    label: "Completed",
    description: "Master ready for review",
    Icon: CheckCircle2,
  },
];

const STAGE_ORDER: Record<JobStatus, number> = {
  queued: 0,
  generating_audio: 1,
  generating_video: 2,
  stitching: 3,
  completed: 4,
  failed: -1,
};

export function JobProgressTracker({
  job,
  isPolling,
  isSimulatingOffline = false,
}: JobProgressTrackerProps) {
  const [isBriefExpanded, setIsBriefExpanded] = useState(true);

  if (!job) return null;

  const activeIndex = STAGE_ORDER[job.status];
  const isFailed = job.status === "failed";
  const hasDirectorDetails = Boolean(
    job.production_brief || (job.scene_prompts && job.scene_prompts.length > 0)
  );

  return (
    <section className="rounded-2xl border border-studio-border bg-studio-surface p-5 shadow-2xl shadow-black/30">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs text-zinc-400">
              Job {job.job_id}
            </span>
            <span className="rounded-md border border-studio-border bg-studio-panel px-2 py-0.5 font-mono text-[11px] text-zinc-300">
              {job.aspect_ratio}
            </span>
          </div>
          <p className="text-sm font-medium text-zinc-100">
            &ldquo;{job.prompt}&rdquo;
          </p>
        </div>

        <div className="flex items-center gap-2">
          {isFailed ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/30 bg-rose-500/10 px-3 py-1 text-xs font-medium text-rose-300">
              <AlertTriangle className="h-3.5 w-3.5" />
              Failed
            </span>
          ) : job.status === "completed" ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Completed
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-violet-500/30 bg-violet-500/10 px-3 py-1 text-xs font-medium text-violet-200">
              <Radio
                className={`h-3.5 w-3.5 ${isPolling ? "animate-pulse" : ""}`}
              />
              {isSimulatingOffline
                ? "Simulated Offline Preview"
                : "Polling every 3s"}
            </span>
          )}
        </div>
      </div>

      {/* 5-Stage Progress Stepper */}
      <div className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-5">
        {PIPELINE_STAGES.map((stage, idx) => {
          const StageIcon = stage.Icon;
          const isComplete =
            !isFailed &&
            (job.status === "completed" ? idx <= 4 : idx < activeIndex);
          const isCurrent =
            !isFailed && job.status !== "completed" && idx === activeIndex;

          return (
            <div
              key={stage.key}
              className={`rounded-xl border p-3 transition ${
                isComplete
                  ? "border-emerald-500/35 bg-emerald-500/10"
                  : isCurrent
                  ? "border-violet-500/60 bg-violet-500/15 shadow-inner shadow-violet-950/30"
                  : isFailed
                  ? "border-rose-500/20 bg-studio-panel/40 opacity-75"
                  : "border-studio-border bg-studio-panel/40 opacity-65"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-zinc-100">
                  {stage.label}
                </span>
                {isCurrent ? (
                  <Loader2 className="h-4 w-4 animate-spin text-violet-300" />
                ) : isComplete ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                ) : (
                  <StageIcon className="h-4 w-4 text-zinc-500" />
                )}
              </div>
              <p className="mt-1 text-[11px] text-zinc-400">
                {stage.description}
              </p>
            </div>
          );
        })}
      </div>

      {/* Failure Alert */}
      {isFailed && (
        <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
          <div>
            <p className="font-medium text-rose-100">Pipeline Halted</p>
            <p className="mt-0.5 text-xs text-rose-200/90">
              {job.error_message ||
                "An unexpected error occurred during media synthesis."}
            </p>
          </div>
        </div>
      )}

      {/* Collapsible Production Brief & Scene Prompts */}
      {hasDirectorDetails && (
        <div className="mt-5 border-t border-studio-border pt-4">
          <button
            type="button"
            onClick={() => setIsBriefExpanded((prev) => !prev)}
            className="flex w-full items-center justify-between text-left text-xs font-semibold uppercase tracking-wider text-zinc-300 hover:text-white"
          >
            <span className="inline-flex items-center gap-2">
              <Sparkles className="h-3.5 w-3.5 text-violet-400" />
              Director&apos;s Production Brief &amp; Scene Breakdown
            </span>
            {isBriefExpanded ? (
              <ChevronUp className="h-4 w-4 text-zinc-400" />
            ) : (
              <ChevronDown className="h-4 w-4 text-zinc-400" />
            )}
          </button>

          {isBriefExpanded && (
            <div className="mt-3 space-y-4">
              {job.production_brief && (
                <div className="grid grid-cols-1 gap-3 rounded-xl border border-studio-border bg-studio-panel/50 p-4 sm:grid-cols-3">
                  <div>
                    <span className="text-[11px] uppercase tracking-wider text-zinc-500">
                      Tempo &amp; Musical Arc
                    </span>
                    <p className="mt-1 text-xs font-medium text-cyan-300">
                      {job.production_brief.bpm
                        ? `${job.production_brief.bpm} BPM`
                        : "Adaptive BPM"}
                    </p>
                    {job.production_brief.musical_arc && (
                      <p className="mt-1 text-xs text-zinc-300">
                        {job.production_brief.musical_arc}
                      </p>
                    )}
                  </div>

                  <div>
                    <span className="text-[11px] uppercase tracking-wider text-zinc-500">
                      Visual Direction
                    </span>
                    <p className="mt-1 text-xs text-zinc-300">
                      {job.production_brief.visual_theme ||
                        "Tailored to active agent preferences"}
                    </p>
                  </div>

                  <div>
                    <span className="text-[11px] uppercase tracking-wider text-zinc-500">
                      Style Tags
                    </span>
                    <p className="mt-1 font-mono text-[11px] text-violet-300">
                      {job.production_brief.style_tags || "studio, atmospheric"}
                    </p>
                  </div>
                </div>
              )}

              {job.scene_prompts && job.scene_prompts.length > 0 && (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  {job.scene_prompts.map((scene, idx) => (
                    <div
                      key={idx}
                      className="space-y-1.5 rounded-xl border border-studio-border bg-studio-panel/40 p-3.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-zinc-200">
                          Scene {idx + 1}
                        </span>
                        <span className="font-mono text-[10px] text-zinc-400">
                          {scene.timestamp_range || `Part ${idx + 1}`}
                        </span>
                      </div>
                      {scene.subject_and_action && (
                        <p className="text-xs text-zinc-300">
                          {scene.subject_and_action}
                        </p>
                      )}
                      {scene.environment_and_lighting && (
                        <p className="text-[11px] text-zinc-400">
                          {scene.environment_and_lighting}
                        </p>
                      )}
                      {scene.camera_movement && (
                        <p className="text-[11px] text-violet-300">
                          Camera: {scene.camera_movement}
                        </p>
                      )}
                      {scene.character_seed && (
                        <span className="inline-block rounded border border-emerald-500/25 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                          {scene.character_seed}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
