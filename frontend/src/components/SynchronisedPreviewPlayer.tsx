"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Film,
  Loader2,
  Music,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import type { FeedbackAction, JobResponse, ScenePrompt } from "@/types/studio";

interface SynchronisedPreviewPlayerProps {
  job: JobResponse;
  onSubmitFeedback: (payload: {
    action: FeedbackAction;
    scene_index?: number;
    feedback_text?: string;
  }) => Promise<void>;
  isSubmittingFeedback: boolean;
  feedbackSuccessMessage: string | null;
}

const QUICK_FEEDBACK_SUGGESTIONS = [
  "Slower camera pan",
  "Warmer amber lighting",
  "Less strobe intensity",
  "Tighter beat-synced cuts",
  "Keep character seed locked",
];

function formatTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function parseTimestampStart(scene: ScenePrompt, index: number, total: number): number {
  if (typeof scene.start_sec === "number") return scene.start_sec;
  if (typeof scene.start_seconds === "number") return scene.start_seconds;
  if (scene.timestamp_range) {
    const match = scene.timestamp_range.match(/(\d+):(\d+)/);
    if (match) {
      return Number(match[1]) * 60 + Number(match[2]);
    }
    const secMatch = scene.timestamp_range.match(/(\d+)/);
    if (secMatch) {
      return Number(secMatch[1]);
    }
  }
  return Math.round((index / Math.max(1, total)) * 30);
}

export function SynchronisedPreviewPlayer({
  job,
  onSubmitFeedback,
  isSubmittingFeedback,
  feedbackSuccessMessage,
}: SynchronisedPreviewPlayerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(30);
  const [mediaError, setMediaError] = useState(false);
  const [selectedSceneIndex, setSelectedSceneIndex] = useState<number | undefined>(
    undefined
  );
  const [isFeedbackModalOpen, setIsFeedbackModalOpen] = useState(false);
  const [feedbackText, setFeedbackText] = useState("");

  const scenes: ScenePrompt[] =
    job.scene_prompts && job.scene_prompts.length > 0
      ? job.scene_prompts
      : [
          {
            scene_index: 0,
            timestamp_range: "00:00 – 00:10",
            subject_and_action: "Opening atmospheric establisher with lead performer",
            environment_and_lighting: "Rain-slicked neon tarmac, volumetric amber fog",
            camera_movement: "Slow anamorphic dolly push-in",
            style: "35mm neo-noir cinema",
          },
          {
            scene_index: 1,
            timestamp_range: "00:10 – 00:20",
            subject_and_action: "Dynamic chorus sequence synced to synth percussion",
            environment_and_lighting: "Rim-lit silhouettes against indigo skyline",
            camera_movement: "Orbiting gimbal tracking shot",
            style: "High-contrast synthwave",
          },
          {
            scene_index: 2,
            timestamp_range: "00:20 – 00:30",
            subject_and_action: "Closing outro frame holding eye contact",
            environment_and_lighting: "Warm tungsten glow fading into mist",
            camera_movement: "Gentle crane pull-back",
            style: "Analogue film grain",
          },
        ];

  const videoSrc = job.final_video_url || job.video_url;
  const audioSrc = job.audio_url;
  const useSeparateAudio = Boolean(audioSrc && !job.final_video_url && videoSrc);
  const useSimulatedCanvas = !videoSrc || mediaError;

  useEffect(() => {
    setMediaError(false);
    setIsPlaying(false);
    setCurrentTime(0);
  }, [job.job_id, videoSrc]);

  // Simulated playback timer when backend returns stub/offline media URLs
  useEffect(() => {
    if (!useSimulatedCanvas || !isPlaying) return;
    const interval = setInterval(() => {
      setCurrentTime((prev) => {
        if (prev + 0.25 >= duration) {
          setIsPlaying(false);
          return 0;
        }
        return prev + 0.25;
      });
    }, 250);
    return () => clearInterval(interval);
  }, [useSimulatedCanvas, isPlaying, duration]);

  const togglePlayback = async () => {
    if (useSimulatedCanvas) {
      setIsPlaying((prev) => !prev);
      return;
    }

    const video = videoRef.current;
    const audio = audioRef.current;
    if (!video) return;

    try {
      if (video.paused) {
        if (useSeparateAudio && audio) {
          audio.currentTime = video.currentTime;
          await Promise.all([video.play(), audio.play()]);
        } else {
          await video.play();
        }
        setIsPlaying(true);
      } else {
        video.pause();
        if (useSeparateAudio && audio) {
          audio.pause();
        }
        setIsPlaying(false);
      }
    } catch {
      setMediaError(true);
    }
  };

  const toggleMute = () => {
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    if (videoRef.current) {
      videoRef.current.muted = nextMuted;
    }
    if (audioRef.current) {
      audioRef.current.muted = nextMuted;
    }
  };

  const seekTo = (targetTime: number) => {
    const clamped = Math.max(0, Math.min(duration, targetTime));
    setCurrentTime(clamped);
    if (videoRef.current && !useSimulatedCanvas) {
      videoRef.current.currentTime = clamped;
    }
    if (audioRef.current && useSeparateAudio) {
      audioRef.current.currentTime = clamped;
    }
  };

  const handleVideoTimeUpdate = () => {
    const video = videoRef.current;
    if (!video) return;
    setCurrentTime(video.currentTime);
    if (useSeparateAudio && audioRef.current) {
      const drift = Math.abs(audioRef.current.currentTime - video.currentTime);
      if (drift > 0.25) {
        audioRef.current.currentTime = video.currentTime;
      }
    }
  };

  const activeSceneIndex = scenes.reduce((acc, scene, idx) => {
    const start = parseTimestampStart(scene, idx, scenes.length);
    return currentTime >= start ? idx : acc;
  }, 0);

  const activeScene = scenes[activeSceneIndex] || scenes[0];
  const bpm = job.production_brief?.bpm || 104;

  const handleOpenRegenerate = (sceneIdx?: number) => {
    setSelectedSceneIndex(sceneIdx);
    setIsFeedbackModalOpen(true);
  };

  const handleConfirmRegenerate = async () => {
    await onSubmitFeedback({
      action: "regenerate",
      scene_index: selectedSceneIndex,
      feedback_text: feedbackText.trim() || undefined,
    });
    setIsFeedbackModalOpen(false);
    setFeedbackText("");
  };

  const appendSuggestion = (suggestion: string) => {
    setFeedbackText((prev) =>
      prev.trim() ? `${prev.trim()}; ${suggestion}` : suggestion
    );
  };

  return (
    <section className="rounded-2xl border border-studio-border bg-studio-surface p-5 shadow-2xl shadow-black/40">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Film className="h-4 w-4 text-violet-400" />
            <h2 className="text-base font-semibold text-zinc-100">
              Synchronised Studio Preview
            </h2>
          </div>
          <p className="mt-0.5 text-xs text-zinc-400">
            Master cut ({job.aspect_ratio}) &bull; {bpm} BPM &bull;{" "}
            {useSeparateAudio
              ? "Dual-stem A/V sync active"
              : useSimulatedCanvas
              ? "Interactive studio preview canvas"
              : "Muxed master stream"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isSubmittingFeedback}
            onClick={() => onSubmitFeedback({ action: "approve" })}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSubmittingFeedback ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Check className="h-4 w-4" />
            )}
            Approve
          </button>

          <button
            type="button"
            disabled={isSubmittingFeedback}
            onClick={() => handleOpenRegenerate(activeSceneIndex)}
            className="inline-flex items-center gap-2 rounded-xl border border-violet-500/40 bg-violet-500/10 px-4 py-2 text-sm font-medium text-violet-200 transition hover:bg-violet-500/20 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <RotateCcw className="h-4 w-4" />
            Regenerate Scene (with feedback)
          </button>
        </div>
      </div>

      {feedbackSuccessMessage && (
        <div className="mb-4 flex items-center gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
          <span>{feedbackSuccessMessage}</span>
        </div>
      )}

      {/* Stage container respecting 16:9 or 9:16 */}
      <div className="flex justify-center rounded-xl border border-studio-border bg-black/70 p-3">
        <div
          className={`relative overflow-hidden rounded-lg bg-zinc-950 ${
            job.aspect_ratio === "9:16"
              ? "aspect-[9/16] w-full max-w-[310px]"
              : "aspect-video w-full"
          }`}
        >
          {!useSimulatedCanvas && videoSrc ? (
            <>
              <video
                ref={videoRef}
                src={videoSrc}
                playsInline
                muted={isMuted}
                onLoadedMetadata={(e) => {
                  const vidDuration = e.currentTarget.duration;
                  if (vidDuration && Number.isFinite(vidDuration)) {
                    setDuration(vidDuration);
                  }
                }}
                onTimeUpdate={handleVideoTimeUpdate}
                onEnded={() => setIsPlaying(false)}
                onError={() => setMediaError(true)}
                className="h-full w-full object-cover"
              />
              {useSeparateAudio && audioSrc && (
                <audio
                  ref={audioRef}
                  src={audioSrc}
                  muted={isMuted}
                  onError={() => {
                    /* Keep video playback working even if audio stem fails */
                  }}
                />
              )}
            </>
          ) : (
            <div className="relative flex h-full w-full flex-col justify-between bg-gradient-to-br from-indigo-950/90 via-zinc-950 to-violet-950/80 p-5">
              {/* Ambient beat visualiser bars */}
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-violet-400/30 bg-violet-500/15 px-2.5 py-1 text-[11px] font-medium text-violet-200">
                  <Sparkles className="h-3 w-3" />
                  Scene {activeSceneIndex + 1} of {scenes.length}
                </span>
                <span className="font-mono text-[11px] text-zinc-400">
                  {activeScene?.timestamp_range || "00:00 – 00:30"}
                </span>
              </div>

              <div className="my-auto space-y-2 text-center">
                <div className="mx-auto flex h-12 items-end justify-center gap-1.5">
                  {[38, 72, 54, 92, 66, 84, 46, 76, 60].map((height, idx) => (
                    <span
                      key={idx}
                      style={{
                        height: `${isPlaying ? Math.max(24, (height + Math.round(currentTime * 19 + idx * 13)) % 100) : height * 0.55}%`,
                      }}
                      className="w-1.5 rounded-full bg-gradient-to-t from-violet-600 to-cyan-400 transition-all duration-200"
                    />
                  ))}
                </div>
                <p className="mx-auto max-w-lg text-sm font-medium text-zinc-100">
                  {activeScene?.subject_and_action || job.prompt}
                </p>
                <p className="mx-auto max-w-md text-xs text-zinc-400">
                  {activeScene?.environment_and_lighting}
                  {activeScene?.camera_movement
                    ? ` — ${activeScene.camera_movement}`
                    : ""}
                </p>
              </div>

              <div className="flex items-center justify-between text-[11px] text-zinc-400">
                <span className="inline-flex items-center gap-1">
                  <Music className="h-3.5 w-3.5 text-cyan-400" />
                  {job.audio_url ? "Audio stem attached" : "Beat-synced studio preview"}
                </span>
                <span className="font-mono">{bpm} BPM</span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Transport & Timeline Controls */}
      <div className="mt-4 space-y-3 rounded-xl border border-studio-border bg-studio-panel/70 p-3.5">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={togglePlayback}
            aria-label={isPlaying ? "Pause preview" : "Play preview"}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-violet-600 text-white transition hover:bg-violet-500"
          >
            {isPlaying ? (
              <Pause className="h-4 w-4" />
            ) : (
              <Play className="h-4 w-4 translate-x-0.5" />
            )}
          </button>

          <span className="w-24 shrink-0 font-mono text-xs text-zinc-300">
            {formatTime(currentTime)} / {formatTime(duration)}
          </span>

          <input
            type="range"
            min={0}
            max={duration}
            step={0.1}
            value={currentTime}
            onChange={(e) => seekTo(Number(e.target.value))}
            aria-label="Seek preview timeline"
            className="h-1.5 w-full cursor-pointer accent-violet-500"
          />

          <button
            type="button"
            onClick={toggleMute}
            aria-label={isMuted ? "Unmute audio" : "Mute audio"}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-studio-border bg-studio-surface text-zinc-300 transition hover:text-white"
          >
            {isMuted ? (
              <VolumeX className="h-4 w-4 text-rose-400" />
            ) : (
              <Volume2 className="h-4 w-4" />
            )}
          </button>
        </div>

        {/* Scene Marker Strip */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {scenes.map((scene, idx) => {
            const start = parseTimestampStart(scene, idx, scenes.length);
            const isActive = idx === activeSceneIndex;
            return (
              <div
                key={idx}
                onClick={() => seekTo(start)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    seekTo(start);
                  }
                }}
                className={`group cursor-pointer rounded-lg border p-2.5 transition ${
                  isActive
                    ? "border-violet-500/60 bg-violet-500/10"
                    : "border-studio-border bg-studio-surface/70 hover:border-zinc-700"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-zinc-200">
                    Scene {idx + 1}
                  </span>
                  <span className="font-mono text-[10px] text-zinc-400">
                    {scene.timestamp_range || `${formatTime(start)}`}
                  </span>
                </div>
                <p className="mt-1 line-clamp-2 text-[11px] text-zinc-400">
                  {scene.subject_and_action || scene.formatted_prompt || "Generated scene"}
                </p>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleOpenRegenerate(idx);
                  }}
                  className="mt-2 inline-flex items-center gap-1 text-[11px] font-medium text-violet-300 opacity-90 hover:text-violet-200"
                >
                  <RotateCcw className="h-3 w-3" />
                  Refine Scene {idx + 1}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Regenerate Scene Modal */}
      {isFeedbackModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="regenerate-modal-title"
        >
          <div className="w-full max-w-lg rounded-2xl border border-studio-border bg-studio-surface p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3
                  id="regenerate-modal-title"
                  className="text-base font-semibold text-zinc-100"
                >
                  Regenerate Scene with Feedback
                </h3>
                <p className="mt-1 text-xs text-zinc-400">
                  Your notes are saved to Active Agent Memory so future tracks and
                  scenes automatically adapt.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsFeedbackModalOpen(false)}
                aria-label="Close dialogue"
                className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-5 space-y-4">
              <div>
                <label className="mb-2 block text-xs font-medium text-zinc-300">
                  Target Scope
                </label>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedSceneIndex(undefined)}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                      selectedSceneIndex === undefined
                        ? "border-violet-500 bg-violet-500/20 text-violet-200"
                        : "border-studio-border bg-studio-panel text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    All Scenes
                  </button>
                  {scenes.map((_, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setSelectedSceneIndex(idx)}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                        selectedSceneIndex === idx
                          ? "border-violet-500 bg-violet-500/20 text-violet-200"
                          : "border-studio-border bg-studio-panel text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      Scene {idx + 1}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-2 block text-xs font-medium text-zinc-300">
                  Quick Direction Chips
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_FEEDBACK_SUGGESTIONS.map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => appendSuggestion(chip)}
                      className="rounded-full border border-studio-border bg-studio-panel px-2.5 py-1 text-[11px] text-zinc-300 transition hover:border-violet-500/50 hover:text-violet-200"
                    >
                      + {chip}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label
                  htmlFor="scene-feedback-input"
                  className="mb-2 block text-xs font-medium text-zinc-300"
                >
                  Creative Direction &amp; Feedback
                </label>
                <textarea
                  id="scene-feedback-input"
                  rows={3}
                  value={feedbackText}
                  onChange={(e) => setFeedbackText(e.target.value)}
                  placeholder="e.g. Slow down the camera pan, remove harsh strobe flashes, and use warmer amber lighting…"
                  className="w-full rounded-xl border border-studio-border bg-studio-panel px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-violet-500 focus:outline-none"
                />
              </div>

              <div className="flex items-start gap-2 rounded-xl border border-amber-500/20 bg-amber-500/5 px-3 py-2 text-[11px] text-amber-200/90">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                <span>
                  Regenerating updates your persistent user preferences and queues a
                  refined render job.
                </span>
              </div>
            </div>

            <div className="mt-6 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setIsFeedbackModalOpen(false)}
                className="rounded-xl border border-studio-border px-4 py-2 text-sm text-zinc-300 transition hover:bg-zinc-800"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isSubmittingFeedback}
                onClick={handleConfirmRegenerate}
                className="inline-flex items-center gap-2 rounded-xl bg-violet-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isSubmittingFeedback ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <RotateCcw className="h-4 w-4" />
                )}
                Submit &amp; Regenerate
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
