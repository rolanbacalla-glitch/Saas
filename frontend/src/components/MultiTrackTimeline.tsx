"use client";

import React, { useState } from "react";
import { Lock, Unlock } from "lucide-react";
import { CoastalArtwork } from "@/components/CoastalArtwork";

interface MultiTrackTimelineProps {
  playheadSeconds: number;
  durationSeconds: number;
  onSeek: (seconds: number) => void;
  vocalEnabled: boolean;
}

interface TrackState {
  id: string;
  label: string;
  sublabel?: string;
  muted: boolean;
  solo: boolean;
  locked: boolean;
  volume: number;
  type: "video" | "audio" | "markers";
}

const INITIAL_TRACKS: TrackState[] = [
  {
    id: "t1",
    label: "Track 1",
    muted: false,
    solo: false,
    locked: false,
    volume: 85,
    type: "video",
  },
  {
    id: "t2",
    label: "Track 2",
    sublabel: "Vocals",
    muted: false,
    solo: false,
    locked: false,
    volume: 76,
    type: "audio",
  },
  {
    id: "t3",
    label: "Track 3",
    sublabel: "Acoustic Guitar & Mellotron",
    muted: false,
    solo: false,
    locked: true,
    volume: 82,
    type: "audio",
  },
  {
    id: "t4",
    label: "Track 4",
    sublabel: "Bass & Foley",
    muted: false,
    solo: false,
    locked: false,
    volume: 72,
    type: "audio",
  },
  {
    id: "t5",
    label: "Track 5",
    sublabel: "Beat Markers",
    muted: false,
    solo: false,
    locked: true,
    volume: 60,
    type: "markers",
  },
];

const RULER_TICKS = [
  "00:00:00",
  "00:30:00",
  "01:00:00",
  "01:30:00",
  "02:00:00",
  "02:30:00",
  "03:00:00",
];

const WAVE_HEIGHTS = [
  32, 54, 72, 40, 86, 62, 48, 90, 68, 38, 76, 84, 52, 64, 92, 58, 44, 78, 88,
  46, 60, 74, 42, 82, 66, 50, 70, 86, 48, 62, 76, 44, 80, 56, 40, 68, 84, 52,
  64, 46, 72, 58, 36, 60, 74, 48, 62, 40,
];

export function MultiTrackTimeline({
  playheadSeconds,
  durationSeconds,
  onSeek,
  vocalEnabled,
}: MultiTrackTimelineProps) {
  const [tracks, setTracks] = useState<TrackState[]>(INITIAL_TRACKS);

  const playheadPercent = Math.min(
    100,
    Math.max(0, (playheadSeconds / Math.max(1, durationSeconds)) * 100)
  );

  const toggleTrackProp = (
    id: string,
    prop: "muted" | "solo" | "locked"
  ) => {
    setTracks((prev) =>
      prev.map((track) =>
        track.id === id ? { ...track, [prop]: !track[prop] } : track
      )
    );
  };

  const updateTrackVolume = (id: string, volume: number) => {
    setTracks((prev) =>
      prev.map((track) => (track.id === id ? { ...track, volume } : track))
    );
  };

  const handleRulerClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    onSeek(Math.round(ratio * durationSeconds));
  };

  return (
    <section
      aria-label="Multi-Track Timeline"
      className="rounded-2xl border border-studio-border bg-studio-panel/90 shadow-xl"
    >
      <div className="flex items-center justify-between border-b border-studio-border px-4 py-2.5">
        <h2 className="text-xs font-semibold tracking-wide text-zinc-200">
          Multi-Track Timeline
        </h2>
        <span className="font-mono text-[11px] text-zinc-500">
          Snap: Beat · 48 kHz
        </span>
      </div>

      <div className="overflow-x-auto">
        <div className="min-w-[760px]">
          {/* Time Ruler Row */}
          <div className="flex border-b border-studio-border bg-studio-surface/60">
            <div className="sticky left-0 z-20 w-44 shrink-0 border-r border-studio-border bg-studio-surface px-3 py-1.5 sm:w-48">
              <span className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                Tracks
              </span>
            </div>
            <div
              onClick={handleRulerClick}
              role="slider"
              aria-label="Timeline playhead"
              aria-valuemin={0}
              aria-valuemax={durationSeconds}
              aria-valuenow={playheadSeconds}
              tabIndex={0}
              className="relative flex flex-1 cursor-pointer items-center justify-between px-3 py-1.5 select-none"
            >
              {RULER_TICKS.map((tick) => (
                <span
                  key={tick}
                  className="font-mono text-[10px] text-zinc-500"
                >
                  {tick}
                </span>
              ))}
              {/* Playhead Handle */}
              <div
                style={{ left: `${playheadPercent}%` }}
                className="pointer-events-none absolute top-0 bottom-0 z-10 -translate-x-1/2"
              >
                <div className="mx-auto h-2.5 w-2.5 rounded-full bg-studio-accent shadow-[0_0_8px_rgba(249,93,22,0.8)]" />
              </div>
            </div>
          </div>

          {/* Tracks */}
          <div className="relative divide-y divide-studio-border/70">
            {/* Continuous Playhead Line across lanes */}
            <div
              style={{ left: `calc(11rem + (100% - 11rem) * ${playheadPercent / 100})` }}
              className="pointer-events-none absolute top-0 bottom-0 z-10 hidden w-px bg-studio-accent/85 sm:left-48 sm:block"
            />

            {tracks.map((track) => {
              const isTrackDisabled =
                track.muted || (track.id === "t2" && !vocalEnabled);

              return (
                <div key={track.id} className="flex items-stretch">
                  {/* Sticky Left Track Header */}
                  <div className="sticky left-0 z-20 flex w-44 shrink-0 flex-col justify-center gap-1.5 border-r border-studio-border bg-studio-panel px-3 py-2.5 sm:w-48">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-medium text-zinc-300">
                        {track.label}
                      </span>
                      <button
                        type="button"
                        onClick={() => toggleTrackProp(track.id, "locked")}
                        aria-label={track.locked ? "Unlock track" : "Lock track"}
                        className="text-zinc-500 transition-colors hover:text-zinc-200"
                      >
                        {track.locked ? (
                          <Lock className="h-3 w-3" />
                        ) : (
                          <Unlock className="h-3 w-3" />
                        )}
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => toggleTrackProp(track.id, "muted")}
                        className={`rounded px-1.5 py-0.5 text-[10px] font-semibold transition-colors ${
                          track.muted
                            ? "bg-studio-accent text-white"
                            : "bg-studio-elevated text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        M
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleTrackProp(track.id, "solo")}
                        className={`rounded px-1.5 py-0.5 text-[10px] font-semibold transition-colors ${
                          track.solo
                            ? "bg-amber-500 text-zinc-950"
                            : "bg-studio-elevated text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        S
                      </button>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={track.volume}
                        onChange={(e) =>
                          updateTrackVolume(track.id, Number(e.target.value))
                        }
                        aria-label={`${track.label} volume`}
                        className="studio-slider w-full"
                      />
                    </div>
                  </div>

                  {/* Track Lane */}
                  <div
                    onClick={handleRulerClick}
                    className={`relative flex flex-1 cursor-pointer items-center px-2 py-2 transition-opacity ${
                      isTrackDisabled ? "opacity-35" : "opacity-100"
                    }`}
                  >
                    {track.type === "video" && (
                      <div className="grid w-full grid-cols-12 gap-1.5">
                        <div className="col-span-7 overflow-hidden rounded-lg border border-white/10 bg-studio-elevated">
                          <div className="border-b border-white/5 px-2 py-0.5 text-[10px] font-medium text-zinc-300">
                            Clip 1: West Coast Highway
                          </div>
                          <div className="grid h-9 grid-cols-6 gap-px bg-zinc-900">
                            {Array.from({ length: 6 }).map((_, idx) => (
                              <CoastalArtwork
                                key={idx}
                                variant="coastal"
                                className="h-full w-full"
                              />
                            ))}
                          </div>
                        </div>

                        <div className="col-span-5 overflow-hidden rounded-lg border border-white/10 bg-studio-elevated">
                          <div className="border-b border-white/5 px-2 py-0.5 text-[10px] font-medium text-zinc-300">
                            Clip 2: Sea Cliff View
                          </div>
                          <div className="grid h-9 grid-cols-4 gap-px bg-zinc-900">
                            {Array.from({ length: 4 }).map((_, idx) => (
                              <CoastalArtwork
                                key={idx}
                                variant="cliff"
                                className="h-full w-full"
                              />
                            ))}
                          </div>
                        </div>
                      </div>
                    )}

                    {track.type === "audio" && (
                      <div className="w-full overflow-hidden rounded-lg border border-white/10 bg-studio-elevated/80 px-2.5 py-1.5">
                        <div className="mb-1 flex items-center justify-between">
                          <span className="text-[10px] font-medium text-zinc-300">
                            {track.sublabel}
                          </span>
                        </div>
                        <div
                          className="flex h-6 items-center gap-[2px]"
                          aria-hidden="true"
                        >
                          {WAVE_HEIGHTS.map((h, idx) => (
                            <span
                              key={idx}
                              style={{
                                height: `${Math.max(15, Math.round(h * 0.22))}px`,
                              }}
                              className="w-1 flex-1 rounded-full bg-zinc-500/75"
                            />
                          ))}
                        </div>
                      </div>
                    )}

                    {track.type === "markers" && (
                      <div className="w-full rounded-lg border border-white/10 bg-studio-surface/70 px-2.5 py-1.5">
                        <div className="mb-1 text-[10px] font-medium text-zinc-400">
                          {track.sublabel}
                        </div>
                        <div className="flex items-center justify-between gap-2">
                          {Array.from({ length: 24 }).map((_, idx) => (
                            <span
                              key={idx}
                              className={`h-2.5 w-px ${
                                idx % 4 === 0
                                  ? "bg-studio-accent"
                                  : "bg-zinc-700"
                              }`}
                            />
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
