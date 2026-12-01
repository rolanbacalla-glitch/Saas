"use client";

import React, { KeyboardEvent, useState } from "react";
import {
  Loader2,
  RectangleHorizontal,
  RectangleVertical,
  Sparkles,
  Wand2,
} from "lucide-react";
import type { AspectRatio } from "@/types/studio";

interface PromptInputBarProps {
  onGenerate: (prompt: string, aspectRatio: AspectRatio) => Promise<void> | void;
  isSubmitting: boolean;
  disabled?: boolean;
}

const STUDIO_PRESETS: Array<{ label: string; prompt: string; ratio: AspectRatio }> = [
  {
    label: "Neo-Noir Rooftop Synthwave",
    prompt:
      "Rain-soaked London rooftop synthwave performance at midnight with warm brass pads, amber street reflections, and slow anamorphic dolly shots.",
    ratio: "16:9",
  },
  {
    label: "Vertical Cyberpunk Alleyway",
    prompt:
      "High-energy nocturnal alley sprint synced to punchy 116 BPM darkwave drums with cobalt neon mist and smooth tracking framing.",
    ratio: "9:16",
  },
  {
    label: "Warm Analogue Studio Session",
    prompt:
      "Intimate late-night vocal and Rhodes piano session lit by tungsten practicals on 35mm film grain at 94 BPM.",
    ratio: "16:9",
  },
];

export function PromptInputBar({
  onGenerate,
  isSubmitting,
  disabled = false,
}: PromptInputBarProps) {
  const [prompt, setPrompt] = useState("");
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>("16:9");

  const canSubmit = prompt.trim().length > 0 && !isSubmitting && !disabled;

  const handleSubmit = async () => {
    if (!canSubmit) return;
    await onGenerate(prompt.trim(), aspectRatio);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
      event.preventDefault();
      void handleSubmit();
    }
  };

  return (
    <section className="rounded-2xl border border-studio-border bg-studio-surface p-5 shadow-2xl shadow-black/40 transition focus-within:border-violet-500/60">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-violet-400" />
          <h2 className="text-sm font-semibold text-zinc-100">
            Studio Production Prompt
          </h2>
        </div>

        {/* Aspect Ratio Selector */}
        <div
          role="group"
          aria-label="Select video aspect ratio"
          className="inline-flex rounded-xl border border-studio-border bg-studio-panel p-1"
        >
          <button
            type="button"
            onClick={() => setAspectRatio("16:9")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              aspectRatio === "16:9"
                ? "bg-violet-600 text-white shadow-sm"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <RectangleHorizontal className="h-3.5 w-3.5" />
            16:9 Widescreen
          </button>
          <button
            type="button"
            onClick={() => setAspectRatio("9:16")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              aspectRatio === "9:16"
                ? "bg-violet-600 text-white shadow-sm"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <RectangleVertical className="h-3.5 w-3.5" />
            9:16 Vertical
          </button>
        </div>
      </div>

      <textarea
        rows={3}
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder="Describe your music video concept, mood, tempo, setting, and visual style…"
        className="w-full resize-none rounded-xl border border-studio-border bg-studio-panel/80 px-4 py-3 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-violet-500 focus:outline-none"
      />

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        {/* Quick-Start Presets */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[11px] font-medium text-zinc-500">
            Presets:
          </span>
          {STUDIO_PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              onClick={() => {
                setPrompt(preset.prompt);
                setAspectRatio(preset.ratio);
              }}
              className="rounded-full border border-studio-border bg-studio-panel px-2.5 py-1 text-[11px] text-zinc-300 transition hover:border-violet-500/50 hover:text-violet-200"
            >
              {preset.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-3">
          <span className="hidden text-[11px] text-zinc-500 sm:inline">
            Ctrl + Enter to generate
          </span>
          <button
            type="button"
            disabled={!canSubmit}
            onClick={() => void handleSubmit()}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-lg shadow-violet-950/50 transition hover:from-violet-500 hover:to-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSubmitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Wand2 className="h-4 w-4" />
            )}
            {isSubmitting ? "Initialising Agents…" : "Generate Track & Video"}
          </button>
        </div>
      </div>
    </section>
  );
}
