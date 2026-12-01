"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Brain,
  Disc3,
  PlayCircle,
  Sparkles,
  Wifi,
  WifiOff,
} from "lucide-react";
import { ActiveMemoryDrawer } from "@/components/ActiveMemoryDrawer";
import { JobProgressTracker } from "@/components/JobProgressTracker";
import { PromptInputBar } from "@/components/PromptInputBar";
import { SynchronisedPreviewPlayer } from "@/components/SynchronisedPreviewPlayer";
import {
  DEMO_USER_ID,
  FALLBACK_MEMORY,
  fetchJobStatus,
  fetchUserMemory,
  generateProject,
  submitJobFeedback,
} from "@/lib/api";
import type {
  AspectRatio,
  FeedbackAction,
  JobResponse,
  JobStatus,
  UserMemoryResponse,
} from "@/types/studio";

const POLL_INTERVAL_MS = 3000;

const TERMINAL_STATUSES: ReadonlySet<JobStatus> = new Set([
  "completed",
  "failed",
]);

function buildOfflineDemoJob(
  prompt: string,
  aspectRatio: AspectRatio,
  status: JobStatus = "queued",
  feedbackNote?: string
): JobResponse {
  const jobId = `demo-${Date.now().toString(36)}`;
  const isReady = status === "completed";
  return {
    job_id: jobId,
    status,
    prompt,
    aspect_ratio: aspectRatio,
    audio_url: isReady ? "https://example.invalid/demo-track.mp3" : null,
    video_url: isReady ? "https://example.invalid/demo-video.mp4" : null,
    final_video_url: isReady ? "https://example.invalid/demo-master.mp4" : null,
    production_brief: {
      title: "Midnight Rooftop Resonance",
      bpm: 104,
      musical_arc:
        "Warm analogue pad intro rising into punchy side-chained synthwave chorus before a stripped-back tape-echo outro.",
      visual_theme:
        feedbackNote
          ? `Refined direction: ${feedbackNote}`
          : "Neo-noir wet tarmac reflections, warm sodium amber highlights, locked character continuity.",
      aspect_ratio: aspectRatio,
      style_tags: "synthwave, neo-noir, 104bpm, analogue brass, atmospheric",
      sections: [
        {
          section: "Intro",
          timestamp_range: "00:00 – 00:10",
          description: "Atmospheric rain textures and slow arpeggiated bass",
        },
        {
          section: "Chorus",
          timestamp_range: "00:10 – 00:22",
          description: "Full drum groove with soaring lead synth and dolly sweep",
        },
        {
          section: "Outro",
          timestamp_range: "00:22 – 00:30",
          description: "Tape-saturated chord decay and crane pull-back",
        },
      ],
    },
    scene_prompts: [
      {
        scene_index: 0,
        timestamp_range: "00:00 – 00:10",
        start_seconds: 0,
        end_seconds: 10,
        subject_and_action:
          "Mira stands on a rain-slicked London rooftop adjusting a vintage modular synth.",
        environment_and_lighting:
          "Misty midnight skyline with warm amber sodium backlight.",
        camera_movement: "Slow anamorphic dolly push-in",
        style: "35mm neo-noir cinema",
        character_seed: "seed-mira-8841-noir",
      },
      {
        scene_index: 1,
        timestamp_range: "00:10 – 00:22",
        start_seconds: 10,
        end_seconds: 22,
        subject_and_action:
          "Kael joins at the vocoder as rain ripples across illuminated glass panels.",
        environment_and_lighting:
          "Deep indigo sky contrasted with violet and cyan rim lighting.",
        camera_movement: "Beat-synced smooth gimbal orbit",
        style: "Anamorphic synthwave",
        character_seed: "seed-kael-3029-chrome",
      },
      {
        scene_index: 2,
        timestamp_range: "00:22 – 00:30",
        start_seconds: 22,
        end_seconds: 30,
        subject_and_action:
          "Final silhouette frame over city lights as the synth chords fade.",
        environment_and_lighting:
          "Soft volumetric fog diffusing distant amber tower beacons.",
        camera_movement: "Gentle crane pull-back",
        style: "Analogue film warmth",
        character_seed: "seed-mira-8841-noir",
      },
    ],
    error_message: null,
  };
}

export function StudioWorkspace() {
  const [memory, setMemory] = useState<UserMemoryResponse>(FALLBACK_MEMORY);
  const [isMemoryLoading, setIsMemoryLoading] = useState<boolean>(true);
  const [isMemoryDrawerOpen, setIsMemoryDrawerOpen] = useState<boolean>(false);

  const [activeJob, setActiveJob] = useState<JobResponse | null>(null);
  const [isSubmittingPrompt, setIsSubmittingPrompt] = useState<boolean>(false);
  const [isPolling, setIsPolling] = useState<boolean>(false);
  const [isSimulatingOffline, setIsSimulatingOffline] = useState<boolean>(false);
  const [lastPromptMeta, setLastPromptMeta] = useState<{
    prompt: string;
    aspectRatio: AspectRatio;
  } | null>(null);

  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [isSubmittingFeedback, setIsSubmittingFeedback] = useState<boolean>(false);
  const [feedbackSuccessMessage, setFeedbackSuccessMessage] = useState<string | null>(
    null
  );

  const offlineTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadMemory = useCallback(async () => {
    setIsMemoryLoading(true);
    const result = await fetchUserMemory(DEMO_USER_ID);
    setMemory(result);
    setIsMemoryLoading(false);
  }, []);

  useEffect(() => {
    void loadMemory();
  }, [loadMemory]);

  useEffect(() => {
    return () => {
      if (offlineTimerRef.current) {
        clearTimeout(offlineTimerRef.current);
      }
    };
  }, []);

  // Poll GET /api/v1/jobs/{job_id} every 3 seconds while job is non-terminal
  useEffect(() => {
    if (!activeJob || isSimulatingOffline) {
      setIsPolling(false);
      return;
    }

    if (TERMINAL_STATUSES.has(activeJob.status)) {
      setIsPolling(false);
      return;
    }

    setIsPolling(true);
    const jobId = activeJob.job_id;
    let cancelled = false;

    const pollOnce = async () => {
      try {
        const updated = await fetchJobStatus(jobId);
        if (!cancelled) {
          setActiveJob(updated);
          if (TERMINAL_STATUSES.has(updated.status)) {
            setIsPolling(false);
            void loadMemory();
          }
        }
      } catch (err) {
        if (!cancelled) {
          setErrorBanner(
            err instanceof Error
              ? err.message
              : "Lost connection whilst polling job status."
          );
        }
      }
    };

    const intervalId = setInterval(() => {
      void pollOnce();
    }, POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      clearInterval(intervalId);
    };
  }, [activeJob, isSimulatingOffline, loadMemory]);

  const runOfflineSimulation = useCallback(
    (prompt: string, aspectRatio: AspectRatio, feedbackNote?: string) => {
      if (offlineTimerRef.current) {
        clearTimeout(offlineTimerRef.current);
      }
      setIsSimulatingOffline(true);
      setErrorBanner(null);
      setFeedbackSuccessMessage(null);

      const stages: JobStatus[] = [
        "queued",
        "generating_audio",
        "generating_video",
        "stitching",
        "completed",
      ];

      setActiveJob(buildOfflineDemoJob(prompt, aspectRatio, "queued", feedbackNote));

      let step = 1;
      const advanceStage = () => {
        if (step >= stages.length) return;
        const nextStatus = stages[step];
        setActiveJob(
          buildOfflineDemoJob(prompt, aspectRatio, nextStatus, feedbackNote)
        );
        step += 1;
        if (step < stages.length) {
          offlineTimerRef.current = setTimeout(advanceStage, 1400);
        }
      };

      offlineTimerRef.current = setTimeout(advanceStage, 1100);
    },
    []
  );

  const handleGenerate = async (prompt: string, aspectRatio: AspectRatio) => {
    setErrorBanner(null);
    setFeedbackSuccessMessage(null);
    setIsSimulatingOffline(false);
    setLastPromptMeta({ prompt, aspectRatio });
    setIsSubmittingPrompt(true);

    try {
      const created = await generateProject({
        prompt,
        aspect_ratio: aspectRatio,
        user_id: DEMO_USER_ID,
      });

      setActiveJob({
        job_id: created.job_id,
        status: created.status,
        prompt,
        aspect_ratio: aspectRatio,
        audio_url: null,
        video_url: null,
        final_video_url: null,
        production_brief: null,
        scene_prompts: null,
        error_message: null,
      });
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : "Unable to reach the studio backend API.";
      setErrorBanner(message);
    } finally {
      setIsSubmittingPrompt(false);
    }
  };

  const handleSubmitFeedback = async (payload: {
    action: FeedbackAction;
    scene_index?: number;
    feedback_text?: string;
  }) => {
    if (!activeJob) return;
    setErrorBanner(null);
    setFeedbackSuccessMessage(null);
    setIsSubmittingFeedback(true);

    if (isSimulatingOffline) {
      if (payload.action === "approve") {
        setFeedbackSuccessMessage(
          "Master approved and preferences saved to Active Agent Memory (offline preview)."
        );
      } else {
        runOfflineSimulation(
          activeJob.prompt,
          activeJob.aspect_ratio,
          payload.feedback_text || `Refined scene ${(payload.scene_index ?? 0) + 1}`
        );
        setFeedbackSuccessMessage(
          "Scene regeneration queued with your creative feedback (offline preview)."
        );
      }
      setIsSubmittingFeedback(false);
      return;
    }

    try {
      const res = await submitJobFeedback(activeJob.job_id, {
        ...payload,
        user_id: DEMO_USER_ID,
      });

      await loadMemory();

      if (payload.action === "regenerate" && res.new_job_id) {
        setActiveJob({
          job_id: res.new_job_id,
          status: "queued",
          prompt: activeJob.prompt,
          aspect_ratio: activeJob.aspect_ratio,
          audio_url: null,
          video_url: null,
          final_video_url: null,
          production_brief: activeJob.production_brief,
          scene_prompts: activeJob.scene_prompts,
          error_message: null,
        });
        setFeedbackSuccessMessage(
          res.memory_updated
            ? `Agent memory updated and regeneration job ${res.new_job_id} queued.`
            : `Regeneration job ${res.new_job_id} queued.`
        );
      } else {
        setFeedbackSuccessMessage(
          res.memory_updated
            ? "Approved! Your creative preferences have been saved to Active Agent Memory."
            : "Master cut approved."
        );
      }
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : "Failed to submit studio feedback."
      );
    } finally {
      setIsSubmittingFeedback(false);
    }
  };

  const learnedCount =
    memory.preferences.liked_styles.length +
    memory.preferences.disliked_elements.length +
    memory.preferences.character_seeds.length;

  return (
    <div className="min-h-screen bg-studio-bg text-zinc-100">
      {/* Subtle radial studio glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 h-96 bg-[radial-gradient(ellipse_at_top,_rgba(139,92,246,0.16),_transparent_70%)]"
      />

      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-30 border-b border-studio-border bg-studio-bg/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-violet-600 to-cyan-500 shadow-lg shadow-violet-950/50">
              <Disc3 className="h-5 w-5 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-semibold tracking-tight text-white">
                  AetherStudio
                </h1>
                <span className="rounded-md border border-violet-500/30 bg-violet-500/10 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-violet-300">
                  AI Director
                </span>
              </div>
              <p className="text-xs text-zinc-400">
                Autonomous Music &amp; Video Production Studio
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span
              className={`hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium sm:inline-flex ${
                memory.isFallback
                  ? "border-amber-500/30 bg-amber-500/10 text-amber-300"
                  : "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
              }`}
            >
              {memory.isFallback ? (
                <>
                  <WifiOff className="h-3.5 w-3.5" />
                  API Offline (Fallback)
                </>
              ) : (
                <>
                  <Wifi className="h-3.5 w-3.5" />
                  Studio API Connected
                </>
              )}
            </span>

            <button
              type="button"
              onClick={() => setIsMemoryDrawerOpen(true)}
              className="inline-flex items-center gap-2 rounded-xl border border-studio-border bg-studio-panel px-3.5 py-2 text-sm font-medium text-zinc-100 transition hover:border-violet-500/50 hover:bg-zinc-800"
            >
              <Brain className="h-4 w-4 text-violet-400" />
              <span>Active Agent Memory</span>
              <span className="rounded-md bg-violet-500/20 px-1.5 py-0.5 font-mono text-xs text-violet-200">
                {learnedCount}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Studio Workspace */}
      <main className="relative mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
        <PromptInputBar
          onGenerate={handleGenerate}
          isSubmitting={isSubmittingPrompt}
        />

        {errorBanner && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-3.5 text-sm text-rose-200">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <div>
                <p className="font-medium text-rose-100">
                  Unable to reach the backend generation service
                </p>
                <p className="mt-0.5 text-xs text-rose-200/80">{errorBanner}</p>
              </div>
            </div>

            {lastPromptMeta && (
              <button
                type="button"
                onClick={() =>
                  runOfflineSimulation(
                    lastPromptMeta.prompt,
                    lastPromptMeta.aspectRatio
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/40 bg-amber-500/15 px-3 py-1.5 text-xs font-medium text-amber-200 transition hover:bg-amber-500/25"
              >
                <PlayCircle className="h-3.5 w-3.5" />
                Run Offline Studio Preview
              </button>
            )}
          </div>
        )}

        {activeJob ? (
          <div className="space-y-6">
            <JobProgressTracker
              job={activeJob}
              isPolling={isPolling}
              isSimulatingOffline={isSimulatingOffline}
            />

            {(activeJob.status === "completed" ||
              activeJob.final_video_url ||
              activeJob.video_url) && (
              <SynchronisedPreviewPlayer
                job={activeJob}
                onSubmitFeedback={handleSubmitFeedback}
                isSubmittingFeedback={isSubmittingFeedback}
                feedbackSuccessMessage={feedbackSuccessMessage}
              />
            )}
          </div>
        ) : (
          <section className="grid grid-cols-1 gap-4 rounded-2xl border border-dashed border-studio-border bg-studio-surface/50 p-6 sm:grid-cols-3">
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-violet-300">
                <Sparkles className="h-3.5 w-3.5" />
                1. Memory-Aware Brief
              </div>
              <p className="text-sm text-zinc-400">
                Creative Director recalls your liked styles, BPM range, colour
                palette, and character seeds before scripting scenes.
              </p>
            </div>
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-cyan-300">
                <Disc3 className="h-3.5 w-3.5" />
                2. Beat-Synced Render
              </div>
              <p className="text-sm text-zinc-400">
                Audio stems and multi-scene visuals render asynchronously with
                live 3-second stage progress polling.
              </p>
            </div>
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-emerald-300">
                <Brain className="h-3.5 w-3.5" />
                3. Iterative Feedback Loop
              </div>
              <p className="text-sm text-zinc-400">
                Approve masters or regenerate individual scenes with written
                notes to refine your studio memory permanently.
              </p>
            </div>
          </section>
        )}
      </main>

      <ActiveMemoryDrawer
        isOpen={isMemoryDrawerOpen}
        onClose={() => setIsMemoryDrawerOpen(false)}
        memory={memory}
        isLoading={isMemoryLoading}
        onRefresh={() => void loadMemory()}
      />
    </div>
  );
}
