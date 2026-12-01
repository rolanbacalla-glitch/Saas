"use client";

import React, { useEffect } from "react";
import {
  Activity,
  Ban,
  Brain,
  Fingerprint,
  History,
  Palette,
  RefreshCw,
  Sparkles,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import type { UserMemoryResponse } from "@/types/studio";

interface ActiveMemoryDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  memory: UserMemoryResponse;
  isLoading: boolean;
  onRefresh: () => void;
}

function resolveSwatchColour(label: string): string {
  const trimmed = label.trim();
  if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(trimmed)) {
    return trimmed;
  }
  const lower = trimmed.toLowerCase();
  const keywordMap: Array<[string, string]> = [
    ["indigo", "#312e81"],
    ["obsidian", "#0f172a"],
    ["midnight", "#0b1026"],
    ["noir", "#18181b"],
    ["violet", "#6d28d9"],
    ["purple", "#7e22ce"],
    ["magenta", "#a21caf"],
    ["cyan", "#0891b2"],
    ["teal", "#0f766e"],
    ["cobalt", "#1d4ed8"],
    ["blue", "#2563eb"],
    ["amber", "#d97706"],
    ["tungsten", "#f59e0b"],
    ["gold", "#ca8a04"],
    ["emerald", "#059669"],
    ["crimson", "#be123c"],
    ["rose", "#e11d48"],
    ["silver", "#94a3b8"],
    ["chrome", "#cbd5e1"],
  ];
  for (const [keyword, hex] of keywordMap) {
    if (lower.includes(keyword)) return hex;
  }
  return "#5b21b6";
}

function formatDateEnGb(isoString: string): string {
  try {
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return isoString;
    return new Intl.DateTimeFormat("en-GB", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    }).format(date);
  } catch {
    return isoString;
  }
}

export function ActiveMemoryDrawer({
  isOpen,
  onClose,
  memory,
  isLoading,
  onRefresh,
}: ActiveMemoryDrawerProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const { preferences, recent_logs, isFallback, user_id } = memory;
  const [minBpm, maxBpm] = preferences.preferred_bpm_range;
  const clampedMin = Math.max(60, Math.min(180, minBpm));
  const clampedMax = Math.max(clampedMin, Math.min(180, maxBpm));
  const leftPercent = ((clampedMin - 60) / 120) * 100;
  const widthPercent = Math.max(6, ((clampedMax - clampedMin) / 120) * 100);

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="active-memory-drawer-title"
      onClick={onClose}
    >
      <aside
        className="flex h-full w-full max-w-lg flex-col border-l border-studio-border bg-studio-surface shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-studio-border px-6 py-5">
          <div>
            <div className="flex items-center gap-2">
              <Brain className="h-5 w-5 text-violet-400" />
              <h2
                id="active-memory-drawer-title"
                className="text-base font-semibold text-zinc-100"
              >
                Active Agent Memory
              </h2>
            </div>
            <p className="mt-1 font-mono text-[11px] text-zinc-400">
              Profile: {user_id}
            </p>
            <div className="mt-2.5 flex items-center gap-2">
              {isFallback ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-medium text-amber-300">
                  <WifiOff className="h-3 w-3" />
                  Offline Preview (Fallback)
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
                  <Wifi className="h-3 w-3" />
                  Live Agent Memory
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onRefresh}
              disabled={isLoading}
              aria-label="Refresh agent memory"
              className="rounded-lg border border-studio-border bg-studio-panel p-2 text-zinc-300 transition hover:border-violet-500/50 hover:text-white disabled:opacity-50"
            >
              <RefreshCw
                className={`h-4 w-4 ${isLoading ? "animate-spin" : ""}`}
              />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close memory drawer"
              className="rounded-lg border border-studio-border bg-studio-panel p-2 text-zinc-300 transition hover:bg-zinc-800 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
          {/* Liked Styles */}
          <section className="space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-300">
              <Sparkles className="h-3.5 w-3.5 text-violet-400" />
              Learned Liked Styles
            </div>
            {preferences.liked_styles.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {preferences.liked_styles.map((style) => (
                  <span
                    key={style}
                    className="rounded-full border border-violet-500/30 bg-violet-500/10 px-3 py-1 text-xs font-medium text-violet-200"
                  >
                    {style}
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-xs text-zinc-500">
                No liked styles recorded yet. Approve a track to teach the studio.
              </p>
            )}
          </section>

          {/* Disliked Elements */}
          <section className="space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-300">
              <Ban className="h-3.5 w-3.5 text-rose-400" />
              Disliked Elements (Suppressed)
            </div>
            {preferences.disliked_elements.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {preferences.disliked_elements.map((item) => (
                  <span
                    key={item}
                    className="rounded-full border border-rose-500/30 bg-rose-500/10 px-3 py-1 text-xs font-medium text-rose-200"
                  >
                    {item}
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-xs text-zinc-500">
                No exclusions recorded yet.
              </p>
            )}
          </section>

          {/* Preferred BPM Range */}
          <section className="space-y-3 rounded-xl border border-studio-border bg-studio-panel/60 p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-300">
                <Activity className="h-3.5 w-3.5 text-cyan-400" />
                Preferred BPM Range
              </div>
              <span className="font-mono text-sm font-semibold text-cyan-300">
                {minBpm} &ndash; {maxBpm} BPM
              </span>
            </div>
            <div className="space-y-1.5">
              <div className="relative h-2 w-full overflow-hidden rounded-full bg-zinc-800">
                <div
                  className="absolute top-0 h-full rounded-full bg-gradient-to-r from-violet-500 to-cyan-400"
                  style={{
                    left: `${leftPercent}%`,
                    width: `${widthPercent}%`,
                  }}
                />
              </div>
              <div className="flex justify-between font-mono text-[10px] text-zinc-500">
                <span>60 BPM</span>
                <span>120 BPM</span>
                <span>180 BPM</span>
              </div>
            </div>
          </section>

          {/* Preferred Colour Palette */}
          <section className="space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-300">
              <Palette className="h-3.5 w-3.5 text-amber-400" />
              Preferred Colour Palette
            </div>
            {preferences.preferred_colour_palette.length > 0 ? (
              <div className="grid grid-cols-5 gap-2">
                {preferences.preferred_colour_palette.map((hex) => (
                  <div
                    key={hex}
                    className="rounded-lg border border-studio-border bg-studio-panel p-1.5 text-center"
                  >
                    <div
                      className="h-8 w-full rounded-md border border-white/10"
                      style={{ backgroundColor: resolveSwatchColour(hex) }}
                    />
                    <span className="mt-1.5 block truncate font-mono text-[10px] text-zinc-300">
                      {hex}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-zinc-500">
                Default studio palette active.
              </p>
            )}
          </section>

          {/* Character Seeds */}
          <section className="space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-300">
              <Fingerprint className="h-3.5 w-3.5 text-emerald-400" />
              Character Continuity Seeds
            </div>
            {preferences.character_seeds.length > 0 ? (
              <div className="space-y-2">
                {preferences.character_seeds.map((entry) => (
                  <div
                    key={`${entry.name}-${entry.seed}`}
                    className="flex items-center justify-between gap-3 rounded-xl border border-studio-border bg-studio-panel/60 px-3.5 py-2.5"
                  >
                    <span className="text-xs font-medium text-zinc-200">
                      {entry.name}
                    </span>
                    <span className="rounded-md border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 font-mono text-[11px] text-emerald-300">
                      {entry.seed}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-zinc-500">
                No locked character seeds yet.
              </p>
            )}
          </section>

          {/* Recent Memory Logs */}
          <section className="space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-zinc-300">
              <History className="h-3.5 w-3.5 text-zinc-400" />
              Recent Memory Logs
            </div>
            {recent_logs.length > 0 ? (
              <div className="space-y-2.5">
                {recent_logs.map((log) => (
                  <div
                    key={log.id}
                    className="space-y-2 rounded-xl border border-studio-border bg-studio-panel/50 p-3.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs font-medium text-zinc-100">
                        {log.prompt}
                      </p>
                      <span className="shrink-0 font-mono text-[10px] text-zinc-500">
                        {formatDateEnGb(log.created_at)}
                      </span>
                    </div>

                    {log.feedback && (
                      <p className="rounded-lg border border-violet-500/20 bg-violet-500/5 px-2.5 py-1.5 text-[11px] text-violet-200">
                        &ldquo;{log.feedback}&rdquo;
                      </p>
                    )}

                    {log.summary && (
                      <p className="text-[11px] text-zinc-400">{log.summary}</p>
                    )}

                    {(log.action || (log.tags && log.tags.length > 0)) && (
                      <div className="flex flex-wrap gap-1.5">
                        {log.action && (
                          <span
                            className={`rounded-md px-2 py-0.5 text-[10px] font-medium uppercase ${
                              log.action === "approve"
                                ? "bg-emerald-500/15 text-emerald-300"
                                : "bg-amber-500/15 text-amber-300"
                            }`}
                          >
                            {log.action}
                          </span>
                        )}
                        {log.tags?.map((tag) => (
                          <span
                            key={tag}
                            className="rounded-md border border-studio-border bg-studio-surface px-2 py-0.5 text-[10px] text-zinc-400"
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-zinc-500">
                No recent vector memory logs found.
              </p>
            )}
          </section>
        </div>
      </aside>
    </div>
  );
}
