"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowUpRight,
  Brain,
  Check,
  FastForward,
  Pause,
  Play,
  Repeat,
  Rewind,
  Share2,
  SkipBack,
  Sparkles,
  WifiOff,
} from "lucide-react";
import { ActiveMemoryDrawer } from "@/components/ActiveMemoryDrawer";
import { AtmosphericBackground } from "@/components/AtmosphericBackground";
import { CoastalArtwork, type ArtworkVariant } from "@/components/CoastalArtwork";
import { JobProgressTracker } from "@/components/JobProgressTracker";
import { MultiTrackTimeline } from "@/components/MultiTrackTimeline";
import { SonovioLogo } from "@/components/SonovioLogo";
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

type StudioTab =
  | "Editor"
  | "Audio Stems"
  | "Visual Director"
  | "Prompt History"
  | "Settings";

const STUDIO_TABS: StudioTab[] = [
  "Editor",
  "Audio Stems",
  "Visual Director",
  "Prompt History",
  "Settings",
];

const POLL_INTERVAL_MS = 3000;
const TERMINAL_STATUSES: ReadonlySet<JobStatus> = new Set([
  "completed",
  "failed",
]);

const PRESET_MAP: Record<
  string,
  {
    title: string;
    audioPrompt: string;
    visualPrompt: string;
    bpm: number;
    musicalKey: string;
    style: string;
    variant: ArtworkVariant;
    subtitle: string;
  }
> = {
  coastal: {
    title: "Coastal Fog — Vol. II",
    audioPrompt:
      "Slow cinematic folk, fingerpicked acoustic guitar, nostalgic analogue tape hiss, warm harmonies, mellotron strings, morning fog over the Pacific coastline...",
    visualPrompt:
      "16mm Kodak film grain, golden hour coastal highway, vintage station wagon driving by cliffs, hazy sea spray, handheld motion...",
    bpm: 74,
    musicalKey: "G Maj",
    style: "Lo-Fi Folk",
    variant: "coastal",
    subtitle: "The tide is turning, cold coast calling home...",
  },
  shibuya: {
    title: "Nightfall in Shibuya",
    audioPrompt:
      "Moody nocturnal synthwave, warm tape-saturated pads, muted Rhodes chords, gentle rain ambience over Tokyo...",
    visualPrompt:
      "35mm anamorphic night street in Shibuya, wet asphalt neon reflections, slow handheld tracking shot...",
    bpm: 96,
    musicalKey: "D Min",
    style: "Noir Synth",
    variant: "shibuya",
    subtitle: "Neon puddles shimmer across the crossing...",
  },
  basement: {
    title: "The Basement Rehearsals",
    audioPrompt:
      "1970s analogue jazz quartet, brushed snare, upright wooden bass, warm Fender Rhodes, intimate room mics...",
    visualPrompt:
      "16mm tungsten-lit basement studio, warm amber practical lamps, close-up shallow depth of field...",
    bpm: 112,
    musicalKey: "F Maj",
    style: "Analogue Jazz",
    variant: "basement",
    subtitle: "Count it in softly from the top...",
  },
  nordic: {
    title: "Nordic Horizons",
    audioPrompt:
      "Minimalist Scandinavian ambient drone, bowed cello harmonics, glacial reverb, soft felt piano...",
    visualPrompt:
      "Wide aerial fjord landscape at dawn, drifting low mist over still mirror water, slow crane glide...",
    bpm: 68,
    musicalKey: "A Min",
    style: "Ambient Score",
    variant: "nordic",
    subtitle: "Still water holds the morning sky...",
  },
};

function buildOfflineDemoJob(
  prompt: string,
  aspectRatio: AspectRatio,
  bpm: number,
  style: string,
  title: string,
  status: JobStatus = "queued"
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
      title,
      bpm,
      musical_arc:
        "Warm analogue intro rising into textured harmonic chorus before an atmospheric tape-echo outro.",
      visual_theme:
        "16mm Kodak film grain, natural coastal light, locked continuity across scenes.",
      aspect_ratio: aspectRatio,
      style_tags: `${style}, ${bpm}bpm, cinematic`,
    },
    scene_prompts: [
      {
        scene_index: 0,
        timestamp_range: "00:00 – 00:55",
        subject_and_action:
          "Vintage station wagon cruises along the misty coastal highway.",
        environment_and_lighting:
          "Golden hour fog rolling off Pacific cliffs.",
        camera_movement: "Slow handheld tracking shot",
        style: "16mm Kodak film grain",
      },
      {
        scene_index: 1,
        timestamp_range: "00:55 – 01:50",
        subject_and_action:
          "Close-up of sea spray breaking against dark basalt rocks.",
        environment_and_lighting: "Diffused amber coastal backlight.",
        camera_movement: "Smooth gimbal push-in",
        style: "16mm Kodak film grain",
      },
    ],
    error_message: null,
  };
}

export function StudioWorkspace() {
  const searchParams = useSearchParams();
  const presetKey = searchParams.get("preset") || "coastal";
  const initialPreset = PRESET_MAP[presetKey] ?? PRESET_MAP.coastal;
  const queryPrompt = searchParams.get("prompt");

  const [activeTab, setActiveTab] = useState<StudioTab>("Editor");
  const [projectTitle, setProjectTitle] = useState(initialPreset.title);
  const [audioPrompt, setAudioPrompt] = useState(
    queryPrompt || initialPreset.audioPrompt
  );
  const [visualPrompt, setVisualPrompt] = useState(initialPreset.visualPrompt);
  const [bpm, setBpm] = useState(initialPreset.bpm);
  const [musicalKey, setMusicalKey] = useState(initialPreset.musicalKey);
  const [styleTag, setStyleTag] = useState(initialPreset.style);
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>("16:9");
  const [vocalEnabled, setVocalEnabled] = useState(true);
  const [artworkVariant, setArtworkVariant] = useState<ArtworkVariant>(
    initialPreset.variant
  );

  // Playback & transport state
  const durationSeconds = 165; // 02:45:00
  const [playheadSeconds, setPlayheadSeconds] = useState(74); // 01:14:02
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLooping, setIsLooping] = useState(false);

  // Backend / memory / polling state
  const [memory, setMemory] = useState<UserMemoryResponse>(FALLBACK_MEMORY);
  const [isMemoryLoading, setIsMemoryLoading] = useState(true);
  const [isMemoryDrawerOpen, setIsMemoryDrawerOpen] = useState(false);
  const [activeJob, setActiveJob] = useState<JobResponse | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isPolling, setIsPolling] = useState(false);
  const [isSimulatingOffline, setIsSimulatingOffline] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [statusToast, setStatusToast] = useState<string | null>(null);
  const [copiedShare, setCopiedShare] = useState(false);

  const offlineTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadMemory = useCallback(async () => {
    setIsMemoryLoading(true);
    try {
      const data = await fetchUserMemory(DEMO_USER_ID);
      setMemory(data);
    } finally {
      setIsMemoryLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMemory();
  }, [loadMemory]);

  // Playback timer
  useEffect(() => {
    if (!isPlaying) return;
    const timer = setInterval(() => {
      setPlayheadSeconds((prev) => {
        if (prev + 1 >= durationSeconds) {
          if (isLooping) return 0;
          setIsPlaying(false);
          return durationSeconds;
        }
        return prev + 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [isPlaying, isLooping]);

  // Poll real backend job if not offline
  useEffect(() => {
    if (!activeJob || isSimulatingOffline) return;
    if (TERMINAL_STATUSES.has(activeJob.status)) {
      setIsPolling(false);
      return;
    }

    setIsPolling(true);
    const interval = setInterval(async () => {
      try {
        const updated = await fetchJobStatus(activeJob.job_id);
        setActiveJob(updated);
        if (TERMINAL_STATUSES.has(updated.status)) {
          setIsPolling(false);
          clearInterval(interval);
        }
      } catch {
        setIsPolling(false);
        clearInterval(interval);
      }
    }, POLL_INTERVAL_MS);

    return () => clearInterval(interval);
  }, [activeJob, isSimulatingOffline]);

  useEffect(() => {
    return () => {
      if (offlineTimerRef.current) clearTimeout(offlineTimerRef.current);
    };
  }, []);

  const formattedTimecode = useMemo(() => {
    const fmt = (sec: number, frames = "02") => {
      const m = Math.floor(sec / 60)
        .toString()
        .padStart(2, "0");
      const s = Math.floor(sec % 60)
        .toString()
        .padStart(2, "0");
      return `${m}:${s}:${frames}`;
    };
    return `${fmt(playheadSeconds, isPlaying ? "14" : "02")} / ${fmt(
      durationSeconds,
      "00"
    )}`;
  }, [playheadSeconds, isPlaying]);

  const handleGenerate = async () => {
    const combinedPrompt = `${audioPrompt.trim()} | Visual: ${visualPrompt.trim()} | BPM: ${bpm}, Key: ${musicalKey}, Style: ${styleTag}, Vocals: ${
      vocalEnabled ? "Enabled" : "Instrumental"
    }`;
    setIsSubmitting(true);
    setErrorBanner(null);
    setStatusToast(null);

    try {
      const res = await generateProject({
        prompt: combinedPrompt,
        aspect_ratio: aspectRatio,
        user_id: DEMO_USER_ID,
      });
      setIsSimulatingOffline(false);
      setActiveJob({
        job_id: res.job_id,
        status: res.status,
        prompt: combinedPrompt,
        aspect_ratio: aspectRatio,
        audio_url: null,
        video_url: null,
        final_video_url: null,
        production_brief: { title: projectTitle, bpm, style_tags: styleTag },
        scene_prompts: null,
        error_message: null,
      });
    } catch {
      // Graceful offline demo progression when API is not running locally
      setIsSimulatingOffline(true);
      const demo = buildOfflineDemoJob(
        combinedPrompt,
        aspectRatio,
        bpm,
        styleTag,
        projectTitle,
        "generating_audio"
      );
      setActiveJob(demo);

      if (offlineTimerRef.current) clearTimeout(offlineTimerRef.current);
      offlineTimerRef.current = setTimeout(() => {
        setActiveJob((prev) =>
          prev ? { ...prev, status: "generating_video" } : prev
        );
        offlineTimerRef.current = setTimeout(() => {
          setActiveJob(
            buildOfflineDemoJob(
              combinedPrompt,
              aspectRatio,
              bpm,
              styleTag,
              projectTitle,
              "completed"
            )
          );
          setStatusToast("Stems & cinema scene ready in offline studio mode.");
        }, 1600);
      }, 1400);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleShare = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedShare(true);
      setTimeout(() => setCopiedShare(false), 2000);
    } catch {
      setCopiedShare(true);
      setTimeout(() => setCopiedShare(false), 2000);
    }
  };

  const handleFeedback = async (action: FeedbackAction, sceneIndex?: number) => {
    if (!activeJob) return;
    try {
      await submitJobFeedback(activeJob.job_id, {
        action,
        scene_index: sceneIndex,
        user_id: DEMO_USER_ID,
      });
      setStatusToast(
        action === "approve"
          ? "Scene approved and saved to creative memory."
          : `Regenerating Scene ${(sceneIndex ?? 0) + 1}...`
      );
    } catch {
      setStatusToast(
        action === "approve"
          ? "Scene approved locally."
          : `Queued local refinement for Scene ${(sceneIndex ?? 0) + 1}.`
      );
    }
  };

  return (
    <div className="relative min-h-screen bg-studio-bg text-zinc-100">
      <AtmosphericBackground variant="studio" />
      {/* Top Studio Header */}
      <header className="sticky top-0 z-30 border-b border-studio-border bg-studio-surface/90 px-4 py-2.5 backdrop-blur-xl sm:px-6">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link href="/" title="Back to Sonovio Home">
              <SonovioLogo size="sm" />
            </Link>
          </div>

          {/* Desktop Segmented Navigation */}
          <nav
            aria-label="Studio sections"
            className="hidden items-center gap-1 rounded-full border border-studio-border bg-studio-bg/80 p-1 lg:flex"
          >
            {STUDIO_TABS.map((tab) => {
              const isActive = activeTab === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setActiveTab(tab)}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-all ${
                    isActive
                      ? "bg-studio-elevated text-white shadow-sm ring-1 ring-white/10"
                      : "text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  {tab}
                </button>
              );
            })}
          </nav>

          {/* Right Quick Actions */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsMemoryDrawerOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-studio-border bg-studio-panel px-2.5 py-1.5 text-xs font-medium text-zinc-300 transition-colors hover:border-zinc-600 hover:text-white"
            >
              <Brain className="h-3.5 w-3.5 text-studio-accent" />
              <span className="hidden sm:inline">Memory</span>
            </button>

            <button
              type="button"
              onClick={handleShare}
              className="inline-flex items-center gap-1.5 rounded-lg border border-studio-border bg-studio-panel px-2.5 py-1.5 text-xs font-medium text-zinc-300 transition-colors hover:border-zinc-600 hover:text-white sm:hidden"
            >
              {copiedShare ? (
                <Check className="h-3.5 w-3.5 text-studio-emerald" />
              ) : (
                <Share2 className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        </div>

        {/* Mobile/Tablet Horizontal Scrollable Tabs */}
        <div className="mt-2.5 flex items-center gap-1.5 overflow-x-auto pb-1 lg:hidden">
          {STUDIO_TABS.map((tab) => {
            const isActive = activeTab === tab;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => setActiveTab(tab)}
                className={`shrink-0 rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                  isActive
                    ? "bg-studio-elevated text-white ring-1 ring-white/15"
                    : "bg-studio-bg/60 text-zinc-400"
                }`}
              >
                {tab}
              </button>
            );
          })}
        </div>
      </header>

      {/* Main Studio Container */}
      <main className="relative z-10 mx-auto max-w-[1440px] space-y-4 px-4 py-4 sm:px-6 sm:py-5">
        {/* Project Sub-header */}
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <div className="flex items-center gap-2">
              {isSimulatingOffline ? (
                <span className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-amber-400">
                  <WifiOff className="h-3 w-3" />
                  OFFLINE DEMO MODE
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-studio-emerald">
                  <span className="h-1.5 w-1.5 rounded-full bg-studio-emerald" />
                  SYNCED TO CLOUD
                </span>
              )}
            </div>
            <h1 className="mt-0.5 text-lg font-semibold tracking-tight text-white sm:text-xl">
              {projectTitle}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
            <span className="font-mono text-[11px] text-zinc-400">
              4K · 24 FPS · 48 kHz · {bpm} BPM · {musicalKey}
            </span>

            <button
              type="button"
              onClick={handleShare}
              className="hidden items-center gap-1.5 rounded-lg border border-studio-border bg-studio-panel px-3 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-600 sm:inline-flex"
            >
              {copiedShare ? "Copied" : "Share"}
            </button>

            <button
              type="button"
              onClick={() => {
                if (activeJob?.final_video_url && !activeJob.final_video_url.includes("example.invalid")) {
                  window.open(activeJob.final_video_url, "_blank", "noopener,noreferrer");
                } else {
                  setStatusToast("4K master render queued for export.");
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-studio-accent px-3.5 py-1.5 text-xs font-semibold text-white shadow-[0_0_20px_rgba(249,93,22,0.3)] transition-all hover:bg-studio-accentHover"
            >
              Export Video
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Status / Error Banners */}
        {errorBanner && (
          <div className="flex items-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
            <span>{errorBanner}</span>
          </div>
        )}
        {statusToast && (
          <div className="flex items-center justify-between rounded-xl border border-studio-accent/30 bg-studio-accent/10 px-4 py-2 text-xs text-orange-100">
            <span>{statusToast}</span>
            <button
              type="button"
              onClick={() => setStatusToast(null)}
              className="text-zinc-400 hover:text-white"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Active Job Pipeline Progress (when running) */}
        {activeJob && !TERMINAL_STATUSES.has(activeJob.status) && (
          <JobProgressTracker
            job={activeJob}
            isPolling={isPolling}
            isSimulatingOffline={isSimulatingOffline}
          />
        )}

        {/* Tab Views */}
        {activeTab === "Editor" && (
          <>
            {/* 12-Column Main Workspace */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              {/* Left Panel: Generation Engine */}
              <section
                aria-label="Generation Engine"
                className="flex flex-col justify-between rounded-2xl border border-studio-border bg-studio-panel/90 p-4 shadow-xl lg:col-span-4"
              >
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-xs font-semibold tracking-wide text-zinc-200">
                      Generation Engine
                    </h2>
                    <div className="flex items-center gap-1 rounded-lg border border-studio-border bg-studio-bg p-0.5 text-[10px]">
                      {(["16:9", "9:16"] as AspectRatio[]).map((ratio) => (
                        <button
                          key={ratio}
                          type="button"
                          onClick={() => setAspectRatio(ratio)}
                          className={`rounded-md px-2 py-0.5 font-mono transition-colors ${
                            aspectRatio === ratio
                              ? "bg-studio-elevated text-white"
                              : "text-zinc-500 hover:text-zinc-300"
                          }`}
                        >
                          {ratio}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Music & Audio Prompt */}
                  <div>
                    <label
                      htmlFor="audio-prompt"
                      className="mb-1.5 block text-[11px] font-medium text-zinc-400"
                    >
                      Music &amp; Audio prompt
                    </label>
                    <textarea
                      id="audio-prompt"
                      rows={4}
                      value={audioPrompt}
                      onChange={(e) => setAudioPrompt(e.target.value)}
                      className="w-full resize-none rounded-xl border border-studio-border bg-studio-surface px-3 py-2.5 text-xs leading-relaxed text-zinc-100 placeholder:text-zinc-600 focus:border-studio-accent/70 focus:outline-none"
                    />
                  </div>

                  {/* Metadata Chips: BPM / Key / Style */}
                  <div className="grid grid-cols-3 gap-2">
                    <label className="flex items-center justify-between rounded-lg border border-studio-border bg-studio-surface px-2.5 py-1.5 text-[11px]">
                      <span className="text-zinc-500">BPM:</span>
                      <input
                        type="number"
                        min={40}
                        max={200}
                        value={bpm}
                        onChange={(e) => setBpm(Number(e.target.value) || 74)}
                        className="w-10 bg-transparent text-right font-mono text-zinc-200 focus:outline-none"
                      />
                    </label>

                    <label className="flex items-center justify-between rounded-lg border border-studio-border bg-studio-surface px-2.5 py-1.5 text-[11px]">
                      <span className="text-zinc-500">Key:</span>
                      <input
                        type="text"
                        value={musicalKey}
                        onChange={(e) => setMusicalKey(e.target.value)}
                        className="w-11 bg-transparent text-right font-mono text-zinc-200 focus:outline-none"
                      />
                    </label>

                    <label className="flex items-center justify-between rounded-lg border border-studio-border bg-studio-surface px-2.5 py-1.5 text-[11px]">
                      <span className="text-zinc-500">Style:</span>
                      <input
                        type="text"
                        value={styleTag}
                        onChange={(e) => setStyleTag(e.target.value)}
                        className="w-14 truncate bg-transparent text-right text-zinc-200 focus:outline-none"
                      />
                    </label>
                  </div>

                  {/* Lyrics / Prompt Vocal Toggle */}
                  <div className="flex items-center justify-between py-0.5">
                    <span className="text-[11px] font-medium text-zinc-300">
                      Lyrics / Prompt Vocal
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={vocalEnabled}
                      onClick={() => setVocalEnabled((prev) => !prev)}
                      className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border border-transparent transition-colors ${
                        vocalEnabled ? "bg-studio-accent" : "bg-zinc-700"
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                          vocalEnabled ? "translate-x-4" : "translate-x-0"
                        }`}
                      />
                    </button>
                  </div>

                  {/* Visual & Film Style */}
                  <div>
                    <label
                      htmlFor="visual-prompt"
                      className="mb-1.5 block text-[11px] font-medium text-zinc-400"
                    >
                      Visual &amp; Film Style
                    </label>
                    <textarea
                      id="visual-prompt"
                      rows={3}
                      value={visualPrompt}
                      onChange={(e) => setVisualPrompt(e.target.value)}
                      className="w-full resize-none rounded-xl border border-studio-border bg-studio-surface px-3 py-2.5 text-xs leading-relaxed text-zinc-100 placeholder:text-zinc-600 focus:border-studio-accent/70 focus:outline-none"
                    />
                  </div>
                </div>

                {/* Generate CTA */}
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={handleGenerate}
                  className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-studio-accent px-4 py-2.5 text-xs font-semibold text-white shadow-[0_0_24px_rgba(249,93,22,0.3)] transition-all hover:bg-studio-accentHover disabled:opacity-60"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {isSubmitting
                    ? "Generating Stems & Scene..."
                    : "Generate Stems & Scene"}
                </button>
              </section>

              {/* Right Panel: Cinema Monitor */}
              <section
                aria-label="Cinema Monitor"
                className="flex flex-col justify-between rounded-2xl border border-studio-border bg-studio-panel/90 p-4 shadow-xl lg:col-span-8"
              >
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="text-xs font-semibold tracking-wide text-zinc-200">
                    Cinema Monitor
                  </h2>
                  <span className="font-mono text-[11px] text-zinc-500">
                    {aspectRatio} · Rec.709
                  </span>
                </div>

                {/* Viewport */}
                <div className="relative overflow-hidden rounded-xl border border-white/10 bg-black">
                  <CoastalArtwork
                    variant={artworkVariant}
                    subtitle={initialPreset.subtitle}
                    className={
                      aspectRatio === "9:16"
                        ? "mx-auto aspect-[9/16] max-h-[340px]"
                        : "aspect-[16/9] w-full"
                    }
                  />
                </div>

                {/* Transport & Scrubber */}
                <div className="mt-3.5 space-y-2.5">
                  <input
                    type="range"
                    min={0}
                    max={durationSeconds}
                    value={playheadSeconds}
                    onChange={(e) => setPlayheadSeconds(Number(e.target.value))}
                    aria-label="Cinema monitor scrubber"
                    className="studio-slider studio-slider-orange w-full"
                  />

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="font-mono text-[11px] text-zinc-300">
                      {formattedTimecode}
                    </span>

                    {/* Centre Transport Buttons */}
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setPlayheadSeconds(0)}
                        aria-label="Skip to start"
                        className="rounded-lg p-1.5 text-zinc-400 transition-colors hover:bg-white/5 hover:text-white"
                      >
                        <SkipBack className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setPlayheadSeconds((p) => Math.max(0, p - 10))
                        }
                        aria-label="Rewind 10 seconds"
                        className="rounded-lg p-1.5 text-zinc-400 transition-colors hover:bg-white/5 hover:text-white"
                      >
                        <Rewind className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsPlaying((prev) => !prev)}
                        aria-label={isPlaying ? "Pause" : "Play"}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-studio-accent text-white shadow-[0_0_20px_rgba(249,93,22,0.4)] transition-transform hover:scale-105"
                      >
                        {isPlaying ? (
                          <Pause className="h-4 w-4" />
                        ) : (
                          <Play className="ml-0.5 h-4 w-4" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setPlayheadSeconds((p) =>
                            Math.min(durationSeconds, p + 10)
                          )
                        }
                        aria-label="Fast forward 10 seconds"
                        className="rounded-lg p-1.5 text-zinc-400 transition-colors hover:bg-white/5 hover:text-white"
                      >
                        <FastForward className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsLooping((prev) => !prev)}
                        aria-label="Toggle loop"
                        className={`rounded-lg p-1.5 transition-colors ${
                          isLooping
                            ? "bg-studio-accent/20 text-studio-accent"
                            : "text-zinc-400 hover:bg-white/5 hover:text-white"
                        }`}
                      >
                        <Repeat className="h-4 w-4" />
                      </button>
                    </div>

                    {/* Stereo L/R Level Meters */}
                    <div className="hidden items-center gap-2 sm:flex" aria-hidden="true">
                      <div className="space-y-1 font-mono text-[9px] text-zinc-500">
                        <div className="flex items-center gap-1.5">
                          <span>L</span>
                          <div className="h-1.5 w-20 overflow-hidden rounded-full bg-zinc-800">
                            <div
                              className={`h-full rounded-full bg-gradient-to-r from-emerald-400 via-amber-400 to-studio-accent transition-all duration-300 ${
                                isPlaying ? "w-4/5" : "w-3/5"
                              }`}
                            />
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span>R</span>
                          <div className="h-1.5 w-20 overflow-hidden rounded-full bg-zinc-800">
                            <div
                              className={`h-full rounded-full bg-gradient-to-r from-emerald-400 via-amber-400 to-studio-accent transition-all duration-300 ${
                                isPlaying ? "w-3/4" : "w-1/2"
                              }`}
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </section>
            </div>

            {/* Bottom Multi-Track Timeline */}
            <MultiTrackTimeline
              playheadSeconds={playheadSeconds}
              durationSeconds={durationSeconds}
              onSeek={setPlayheadSeconds}
              vocalEnabled={vocalEnabled}
            />
          </>
        )}

        {/* Audio Stems Tab */}
        {activeTab === "Audio Stems" && (
          <section className="rounded-2xl border border-studio-border bg-studio-panel p-5">
            <h2 className="text-sm font-semibold text-white">
              Isolated Broadcast Audio Stems (48 kHz / 24-bit)
            </h2>
            <p className="mt-1 text-xs text-zinc-400">
              Export or audition individual stems generated for {projectTitle}.
            </p>
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {[
                { name: "Vocals", info: vocalEnabled ? "Active · -14 LUFS" : "Muted" },
                { name: "Acoustic Guitar & Mellotron", info: "Stereo · 74 BPM" },
                { name: "Bass & Foley", info: "Mono Sub + Room" },
                { name: "Master Bus", info: "Tape Saturated" },
              ].map((stem) => (
                <div
                  key={stem.name}
                  className="rounded-xl border border-studio-border bg-studio-surface p-4"
                >
                  <p className="text-xs font-semibold text-zinc-100">{stem.name}</p>
                  <p className="mt-1 font-mono text-[11px] text-zinc-400">{stem.info}</p>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Visual Director Tab */}
        {activeTab === "Visual Director" && (
          <section className="rounded-2xl border border-studio-border bg-studio-panel p-5">
            <h2 className="text-sm font-semibold text-white">
              Visual Director — Scene Breakdown
            </h2>
            <p className="mt-1 text-xs text-zinc-400">
              Approve or regenerate individual cinema shots while preserving character continuity.
            </p>
            <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
              {(
                activeJob?.scene_prompts ?? [
                  {
                    scene_index: 0,
                    timestamp_range: "00:00 – 00:55",
                    subject_and_action:
                      "Vintage station wagon cruises along the misty coastal highway.",
                    camera_movement: "Slow handheld tracking shot",
                  },
                  {
                    scene_index: 1,
                    timestamp_range: "00:55 – 01:50",
                    subject_and_action:
                      "Sea cliff waves and drifting Pacific fog in golden hour light.",
                    camera_movement: "Smooth gimbal push-in",
                  },
                ]
              ).map((scene, idx) => (
                <div
                  key={idx}
                  className="flex flex-col justify-between rounded-xl border border-studio-border bg-studio-surface p-4"
                >
                  <div>
                    <span className="font-mono text-[11px] text-studio-accent">
                      SCENE {idx + 1} · {scene.timestamp_range}
                    </span>
                    <p className="mt-2 text-xs text-zinc-200">
                      {scene.subject_and_action}
                    </p>
                    <p className="mt-1 text-[11px] text-zinc-400">
                      Camera: {scene.camera_movement}
                    </p>
                  </div>
                  <div className="mt-4 flex gap-2">
                    <button
                      type="button"
                      onClick={() => handleFeedback("approve", idx)}
                      className="rounded-lg bg-studio-elevated px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-700"
                    >
                      Approve Shot
                    </button>
                    <button
                      type="button"
                      onClick={() => handleFeedback("regenerate", idx)}
                      className="rounded-lg border border-studio-accent/40 bg-studio-accent/10 px-3 py-1.5 text-xs font-medium text-studio-accent hover:bg-studio-accent/20"
                    >
                      Regenerate
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Prompt History Tab */}
        {activeTab === "Prompt History" && (
          <section className="rounded-2xl border border-studio-border bg-studio-panel p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">
                Prompt History &amp; Creative Memory
              </h2>
              <button
                type="button"
                onClick={() => setIsMemoryDrawerOpen(true)}
                className="text-xs font-medium text-studio-accent hover:underline"
              >
                Open Full Memory Drawer →
              </button>
            </div>
            <div className="mt-4 space-y-2.5">
              {memory.recent_logs.map((log) => (
                <div
                  key={log.id}
                  className="rounded-xl border border-studio-border bg-studio-surface p-3.5"
                >
                  <p className="text-xs font-medium text-zinc-100">{log.prompt}</p>
                  {log.summary && (
                    <p className="mt-1 text-[11px] text-zinc-400">{log.summary}</p>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Settings Tab */}
        {activeTab === "Settings" && (
          <section className="rounded-2xl border border-studio-border bg-studio-panel p-5">
            <h2 className="text-sm font-semibold text-white">Studio Settings</h2>
            <div className="mt-4 grid max-w-lg grid-cols-1 gap-4">
              <label className="block">
                <span className="text-xs text-zinc-400">Project Title</span>
                <input
                  type="text"
                  value={projectTitle}
                  onChange={(e) => setProjectTitle(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-studio-border bg-studio-surface px-3 py-2 text-xs text-zinc-100 focus:border-studio-accent focus:outline-none"
                />
              </label>
              <label className="block">
                <span className="text-xs text-zinc-400">Scene Artwork Preset</span>
                <select
                  value={artworkVariant}
                  onChange={(e) =>
                    setArtworkVariant(e.target.value as ArtworkVariant)
                  }
                  className="mt-1 w-full rounded-xl border border-studio-border bg-studio-surface px-3 py-2 text-xs text-zinc-100 focus:border-studio-accent focus:outline-none"
                >
                  <option value="coastal">Coastal Highway (16mm)</option>
                  <option value="shibuya">Nightfall in Shibuya (35mm)</option>
                  <option value="basement">The Basement Rehearsals</option>
                  <option value="nordic">Nordic Horizons</option>
                </select>
              </label>
            </div>
          </section>
        )}
      </main>

      {/* Active Memory Drawer */}
      <ActiveMemoryDrawer
        isOpen={isMemoryDrawerOpen}
        onClose={() => setIsMemoryDrawerOpen(false)}
        memory={memory}
        isLoading={isMemoryLoading}
        onRefresh={loadMemory}
      />
    </div>
  );
}
