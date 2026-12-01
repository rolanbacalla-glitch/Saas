"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowUpRight,
  Check,
  Film,
  Menu,
  Music2,
  Pause,
  Play,
  Sparkles,
  Waves,
  X,
} from "lucide-react";
import { CoastalArtwork, type ArtworkVariant } from "@/components/CoastalArtwork";
import { SonovioLogo } from "@/components/SonovioLogo";

interface CuratedCreation {
  id: string;
  index: string;
  title: string;
  subtitle: string;
  duration: string;
  variant: ArtworkVariant;
  prompt: string;
  visualPrompt: string;
  bpm: number;
  musicalKey: string;
  style: string;
}

const CURATED_CREATIONS: CuratedCreation[] = [
  {
    id: "shibuya",
    index: "01",
    title: "NIGHTFALL IN SHIBUYA",
    subtitle: "35mm Tokyo at dusk",
    duration: "02:10",
    variant: "shibuya",
    prompt:
      "Moody nocturnal synthwave, warm tape-saturated pads, muted Rhodes chords, gentle rain ambience over Tokyo...",
    visualPrompt:
      "35mm anamorphic night street in Shibuya, wet asphalt neon reflections, slow handheld tracking shot...",
    bpm: 96,
    musicalKey: "D Min",
    style: "Noir Synth",
  },
  {
    id: "basement",
    index: "02",
    title: "THE BASEMENT REHEARSALS",
    subtitle: "1970s analogue jazz quartet",
    duration: "02:30",
    variant: "basement",
    prompt:
      "1970s analogue jazz quartet, brushed snare, upright wooden bass, warm Fender Rhodes, intimate room mics...",
    visualPrompt:
      "16mm tungsten-lit basement studio, warm amber practical lamps, close-up shallow depth of field...",
    bpm: 112,
    musicalKey: "F Maj",
    style: "Analogue Jazz",
  },
  {
    id: "nordic",
    index: "03",
    title: "NORDIC HORIZONS",
    subtitle: "Scandinavian ambient drone",
    duration: "00:40",
    variant: "nordic",
    prompt:
      "Minimalist Scandinavian ambient drone, bowed cello harmonics, glacial reverb, soft felt piano...",
    visualPrompt:
      "Wide aerial fjord landscape at dawn, drifting low mist over still mirror water, slow crane glide...",
    bpm: 68,
    musicalKey: "A Min",
    style: "Ambient Score",
  },
];

const WAVEFORM_BARS = [
  24, 42, 65, 38, 82, 55, 70, 92, 48, 60, 35, 78, 88, 52, 44, 68, 95, 72, 46,
  62, 84, 58, 36, 74, 90, 64, 48, 76, 54, 40, 86, 66, 50, 72, 34, 60, 80, 45,
  68, 52, 38, 64, 48, 30,
];

export function LandingPage() {
  const router = useRouter();
  const [promptInput, setPromptInput] = useState(
    "Slow cinematic folk, 16mm grain, morning fog over the Pacific coastline..."
  );
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isFeaturedPlaying, setIsFeaturedPlaying] = useState(false);
  const [featuredSeconds, setFeaturedSeconds] = useState(74); // 01:14
  const featuredDuration = 165; // 02:45

  useEffect(() => {
    if (!isFeaturedPlaying) return;
    const timer = setInterval(() => {
      setFeaturedSeconds((prev) => (prev + 1 >= featuredDuration ? 0 : prev + 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [isFeaturedPlaying]);

  const formattedFeaturedTime = useMemo(() => {
    const format = (sec: number) => {
      const m = Math.floor(sec / 60)
        .toString()
        .padStart(2, "0");
      const s = Math.floor(sec % 60)
        .toString()
        .padStart(2, "0");
      return `${m}:${s}:00`;
    };
    return `${format(featuredSeconds)} / ${format(featuredDuration)}`;
  }, [featuredSeconds]);

  const handleGenerateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = encodeURIComponent(promptInput.trim());
    router.push(`/studio${q ? `?prompt=${q}` : ""}`);
  };

  return (
    <div className="relative min-h-screen overflow-x-hidden bg-studio-bg text-zinc-100">
      {/* Atmospheric Hero Backdrop */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[760px] overflow-hidden">
        <CoastalArtwork
          variant="coastal"
          className="h-full w-full scale-105 opacity-30 blur-[2px]"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-studio-bg/65 via-studio-bg/75 to-studio-bg" />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(249,93,22,0.12),transparent_60%)]" />
      </div>

      {/* Floating Glassmorphic Navigation */}
      <header className="sticky top-0 z-40 px-4 pt-3 sm:px-6 sm:pt-4">
        <nav
          aria-label="Primary navigation"
          className="mx-auto flex max-w-6xl items-center justify-between rounded-2xl border border-white/10 bg-studio-surface/80 px-4 py-2.5 backdrop-blur-xl sm:px-6"
        >
          <Link href="/" className="shrink-0">
            <SonovioLogo />
          </Link>

          {/* Desktop nav links */}
          <div className="hidden items-center gap-7 text-sm text-zinc-300 md:flex">
            <a
              href="#showcase"
              className="transition-colors hover:text-white"
            >
              Showcase
            </a>
            <Link
              href="/studio"
              className="transition-colors hover:text-white"
            >
              Studio
            </Link>
            <a
              href="#pricing"
              className="transition-colors hover:text-white"
            >
              Pricing
            </a>
            <a
              href="#manifesto"
              className="transition-colors hover:text-white"
            >
              Manifesto
            </a>
          </div>

          {/* Right actions */}
          <div className="flex items-center gap-2 sm:gap-3">
            <Link
              href="/studio"
              className="hidden rounded-lg px-3 py-1.5 text-sm font-medium text-zinc-300 transition-colors hover:text-white sm:inline-flex"
            >
              Log in
            </Link>
            <Link
              href="/studio"
              className="inline-flex items-center gap-1.5 rounded-lg bg-studio-accent px-3.5 py-1.5 text-xs font-semibold text-white shadow-[0_0_20px_rgba(249,93,22,0.3)] transition-all hover:bg-studio-accentHover sm:px-4 sm:py-2 sm:text-sm"
            >
              Start creating
            </Link>
            <button
              type="button"
              onClick={() => setIsMobileMenuOpen((prev) => !prev)}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-zinc-200 transition-colors hover:bg-white/10 md:hidden"
              aria-label={isMobileMenuOpen ? "Close menu" : "Open menu"}
              aria-expanded={isMobileMenuOpen}
            >
              {isMobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </nav>

        {/* Mobile Menu Drawer */}
        {isMobileMenuOpen && (
          <div className="mx-auto mt-2 max-w-6xl rounded-2xl border border-white/10 bg-studio-panel/95 p-4 shadow-2xl backdrop-blur-xl md:hidden">
            <div className="flex flex-col gap-1 text-sm">
              <a
                href="#showcase"
                onClick={() => setIsMobileMenuOpen(false)}
                className="rounded-lg px-3 py-2.5 text-zinc-200 hover:bg-white/5"
              >
                Showcase
              </a>
              <Link
                href="/studio"
                onClick={() => setIsMobileMenuOpen(false)}
                className="rounded-lg px-3 py-2.5 text-zinc-200 hover:bg-white/5"
              >
                Studio Workspace
              </Link>
              <a
                href="#pricing"
                onClick={() => setIsMobileMenuOpen(false)}
                className="rounded-lg px-3 py-2.5 text-zinc-200 hover:bg-white/5"
              >
                Pricing
              </a>
              <a
                href="#manifesto"
                onClick={() => setIsMobileMenuOpen(false)}
                className="rounded-lg px-3 py-2.5 text-zinc-200 hover:bg-white/5"
              >
                Manifesto
              </a>
            </div>
          </div>
        )}
      </header>

      {/* Hero Section */}
      <main className="relative z-10">
        <section className="mx-auto max-w-5xl px-4 pb-12 pt-10 text-center sm:px-6 sm:pt-16">
          <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3.5 py-1 text-[11px] font-medium tracking-[0.14em] text-zinc-300 backdrop-blur-md">
            <Sparkles className="h-3 w-3 text-studio-accent" />
            INTRODUCING SONOVIO STUDIO 2.0
          </div>

          <h1 className="mx-auto max-w-4xl font-serif text-4xl leading-[1.06] tracking-tight text-zinc-50 sm:text-6xl lg:text-[68px]">
            Sound in motion. Motion in sound.
          </h1>

          <p className="mx-auto mt-5 max-w-2xl text-sm leading-relaxed text-zinc-300 sm:text-base">
            Compose original tracks and direct synced cinema from a single creative
            prompt. Built for filmmakers, musicians, and independent storytellers.
          </p>

          {/* Hero Prompt Bar */}
          <form
            onSubmit={handleGenerateSubmit}
            className="mx-auto mt-8 flex max-w-2xl flex-col gap-2 rounded-2xl border border-white/15 bg-studio-surface/90 p-2 shadow-2xl backdrop-blur-xl sm:flex-row sm:items-center"
          >
            <div className="flex flex-1 items-center gap-2 px-3 py-1.5">
              <span className="shrink-0 text-xs font-medium text-zinc-400">
                Prompt:
              </span>
              <input
                type="text"
                value={promptInput}
                onChange={(e) => setPromptInput(e.target.value)}
                aria-label="Creative prompt"
                placeholder="Describe your soundtrack and cinema scene..."
                className="w-full bg-transparent text-left text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-studio-accent px-5 py-2.5 text-sm font-semibold text-white shadow-[0_0_24px_rgba(249,93,22,0.35)] transition-all hover:bg-studio-accentHover"
            >
              Generate
              <ArrowUpRight className="h-4 w-4" />
            </button>
          </form>

          {/* Feature Micro-Badges */}
          <div className="mt-5 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs text-zinc-400">
            <span className="inline-flex items-center gap-1.5">
              <Film className="h-3.5 w-3.5 text-zinc-400" />
              4K Cinema Output
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Music2 className="h-3.5 w-3.5 text-zinc-400" />
              Broadcast Audio Stems
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Waves className="h-3.5 w-3.5 text-zinc-400" />
              Zero Latency Sync
            </span>
          </div>

          {/* Featured Showcase Card (Coastal Fog · Vol. II) */}
          <div className="mx-auto mt-10 max-w-3xl rounded-2xl border border-white/10 bg-studio-panel/90 p-4 text-left shadow-2xl backdrop-blur-xl sm:p-5">
            <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
              <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-zinc-300">
                COASTAL FOG · VOL. II{" "}
                <span className="text-zinc-500">— Original Soundtrack by Sonovio</span>
              </p>
              <Link
                href="/studio?preset=coastal"
                className="inline-flex items-center gap-1 text-xs font-medium text-studio-accent hover:text-studio-accentHover"
              >
                Open in Studio
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            <div className="grid grid-cols-1 items-center gap-4 md:grid-cols-12">
              {/* Video preview frame */}
              <div className="relative overflow-hidden rounded-xl border border-white/10 md:col-span-8">
                <CoastalArtwork
                  variant="coastal"
                  className="aspect-[16/9] w-full"
                />
                <button
                  type="button"
                  onClick={() => setIsFeaturedPlaying((prev) => !prev)}
                  aria-label={isFeaturedPlaying ? "Pause preview" : "Play preview"}
                  className="absolute bottom-3 left-3 inline-flex h-9 w-9 items-center justify-center rounded-full bg-black/70 text-white backdrop-blur-md transition-transform hover:scale-105"
                >
                  {isFeaturedPlaying ? (
                    <Pause className="h-4 w-4" />
                  ) : (
                    <Play className="ml-0.5 h-4 w-4" />
                  )}
                </button>
              </div>

              {/* Album Cover + Peeking Vinyl Disc */}
              <div className="flex items-center justify-center md:col-span-4">
                <div className="relative flex items-center">
                  {/* Vinyl Disc */}
                  <div
                    className={`relative -mr-14 ml-12 h-28 w-28 rounded-full border border-zinc-700/80 bg-[radial-gradient(circle,#18181b_25%,#09090b_26%,#18181b_45%,#09090b_46%,#18181b_68%,#09090b_100%)] shadow-xl transition-transform duration-700 sm:h-32 sm:w-32 ${
                      isFeaturedPlaying ? "animate-[spin_6s_linear_infinite]" : ""
                    }`}
                  >
                    <div className="absolute inset-0 m-auto h-9 w-9 rounded-full bg-studio-accent ring-4 ring-zinc-900" />
                    <div className="absolute inset-0 m-auto h-2.5 w-2.5 rounded-full bg-zinc-950" />
                  </div>
                  {/* Sleeve */}
                  <div className="relative z-10 -ml-20 h-32 w-32 overflow-hidden rounded-lg border border-white/15 shadow-2xl sm:h-36 sm:w-36">
                    <CoastalArtwork variant="coastal" className="h-full w-full" />
                  </div>
                </div>
              </div>
            </div>

            {/* Audio Transport & Waveform Bar */}
            <div className="mt-4 flex items-center gap-3 rounded-xl border border-white/10 bg-studio-bg/80 px-3 py-2.5">
              <button
                type="button"
                onClick={() => setIsFeaturedPlaying((prev) => !prev)}
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/10 text-white transition-colors hover:bg-studio-accent"
                aria-label={isFeaturedPlaying ? "Pause track" : "Play track"}
              >
                {isFeaturedPlaying ? (
                  <Pause className="h-3.5 w-3.5" />
                ) : (
                  <Play className="ml-0.5 h-3.5 w-3.5" />
                )}
              </button>

              <span className="shrink-0 font-mono text-[11px] text-zinc-300">
                {formattedFeaturedTime}
              </span>

              {/* Waveform Bars */}
              <div
                className="flex flex-1 items-center gap-[3px] overflow-hidden"
                aria-hidden="true"
              >
                {WAVEFORM_BARS.map((height, idx) => {
                  const progressRatio = featuredSeconds / featuredDuration;
                  const isActive = idx / WAVEFORM_BARS.length <= progressRatio;
                  return (
                    <span
                      key={idx}
                      style={{ height: `${Math.max(18, Math.round(height * 0.28))}px` }}
                      className={`w-1 flex-1 rounded-full transition-colors ${
                        isActive ? "bg-studio-accent" : "bg-zinc-700"
                      }`}
                    />
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* Curated Creations · From the Community */}
        <section
          id="showcase"
          className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16"
        >
          <div className="mb-6 flex items-center justify-between gap-4">
            <h2 className="font-mono text-xs uppercase tracking-[0.18em] text-zinc-400">
              CURATED CREATIONS · FROM THE COMMUNITY
            </h2>
            <Link
              href="/studio"
              className="text-xs font-medium text-zinc-300 transition-colors hover:text-white"
            >
              Launch Studio →
            </Link>
          </div>

          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {CURATED_CREATIONS.map((item) => (
              <Link
                key={item.id}
                href={`/studio?preset=${item.id}`}
                className="group overflow-hidden rounded-2xl border border-white/10 bg-studio-panel/80 transition-all hover:-translate-y-0.5 hover:border-white/20"
              >
                <div className="relative aspect-[16/10] w-full overflow-hidden">
                  <CoastalArtwork
                    variant={item.variant}
                    className="h-full w-full transition-transform duration-500 group-hover:scale-105"
                  />
                  <span className="absolute bottom-3 left-3 inline-flex h-8 w-8 items-center justify-center rounded-full bg-black/70 text-white backdrop-blur-md transition-colors group-hover:bg-studio-accent">
                    <Play className="ml-0.5 h-3.5 w-3.5" />
                  </span>
                  <span className="absolute bottom-3 right-3 rounded-md bg-black/70 px-2 py-0.5 font-mono text-[11px] text-zinc-200 backdrop-blur-md">
                    {item.duration}
                  </span>
                </div>
                <div className="p-4">
                  <p className="font-mono text-xs font-semibold tracking-wider text-zinc-100">
                    {item.index} / {item.title}
                  </p>
                  <p className="mt-1 text-xs text-zinc-400">{item.subtitle}</p>
                </div>
              </Link>
            ))}
          </div>
        </section>

        {/* Pricing Section */}
        <section
          id="pricing"
          className="mx-auto max-w-6xl border-t border-white/10 px-4 py-14 sm:px-6 sm:py-16"
        >
          <div className="mb-8 max-w-xl">
            <p className="font-mono text-xs uppercase tracking-[0.18em] text-studio-accent">
              PRICING
            </p>
            <h2 className="mt-2 font-serif text-3xl text-zinc-50 sm:text-4xl">
              Simple studio tiers for every production.
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
            {[
              {
                name: "Independent",
                price: "£0",
                period: "/month",
                description: "Explore prompt-to-cinema and stem generation.",
                features: [
                  "10 studio generations per month",
                  "1080p cinema preview",
                  "MP3 stereo mixdown",
                ],
                highlight: false,
              },
              {
                name: "Director",
                price: "£24",
                period: "/month",
                description: "Full multi-track stems, 4K export, and persistent memory.",
                features: [
                  "Unlimited studio drafts",
                  "4K 24fps cinema output",
                  "48 kHz isolated WAV stems",
                  "Scene-level regeneration",
                ],
                highlight: true,
              },
              {
                name: "Studio Team",
                price: "£79",
                period: "/month",
                description: "Shared creative memory and commercial licensing.",
                features: [
                  "5 collaborator seats",
                  "Shared character & style seeds",
                  "Priority GPU render queue",
                ],
                highlight: false,
              },
            ].map((tier) => (
              <div
                key={tier.name}
                className={`flex flex-col justify-between rounded-2xl border p-6 ${
                  tier.highlight
                    ? "border-studio-accent/60 bg-studio-panel shadow-[0_0_32px_rgba(249,93,22,0.12)]"
                    : "border-white/10 bg-studio-surface/70"
                }`}
              >
                <div>
                  <div className="flex items-center justify-between">
                    <h3 className="text-base font-semibold text-zinc-100">
                      {tier.name}
                    </h3>
                    {tier.highlight && (
                      <span className="rounded-full bg-studio-accent/20 px-2.5 py-0.5 text-[11px] font-medium text-studio-accent">
                        Popular
                      </span>
                    )}
                  </div>
                  <div className="mt-4 flex items-baseline gap-1">
                    <span className="text-3xl font-bold text-white">
                      {tier.price}
                    </span>
                    <span className="text-xs text-zinc-400">{tier.period}</span>
                  </div>
                  <p className="mt-2 text-xs text-zinc-400">{tier.description}</p>
                  <ul className="mt-5 space-y-2.5 text-xs text-zinc-300">
                    {tier.features.map((feat) => (
                      <li key={feat} className="flex items-center gap-2">
                        <Check className="h-3.5 w-3.5 shrink-0 text-studio-accent" />
                        {feat}
                      </li>
                    ))}
                  </ul>
                </div>

                <Link
                  href="/studio"
                  className={`mt-6 inline-flex items-center justify-center rounded-xl px-4 py-2.5 text-xs font-semibold transition-colors ${
                    tier.highlight
                      ? "bg-studio-accent text-white hover:bg-studio-accentHover"
                      : "border border-white/15 bg-white/5 text-zinc-200 hover:bg-white/10"
                  }`}
                >
                  Start in Studio
                </Link>
              </div>
            ))}
          </div>
        </section>

        {/* Manifesto Section */}
        <section
          id="manifesto"
          className="mx-auto max-w-4xl border-t border-white/10 px-4 py-14 text-center sm:px-6 sm:py-16"
        >
          <p className="font-mono text-xs uppercase tracking-[0.18em] text-zinc-500">
            MANIFESTO
          </p>
          <blockquote className="mt-4 font-serif text-2xl leading-snug text-zinc-200 sm:text-4xl">
            &ldquo;Great cinema is half-heard before it is seen. Sonovio treats
            rhythm, harmony, and frame composition as a single indivisible craft.&rdquo;
          </blockquote>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-white/10 px-4 py-8 sm:px-6">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 text-xs text-zinc-500 sm:flex-row">
          <SonovioLogo size="sm" />
          <p>© {new Date().getFullYear()} Sonovio Studio. Crafted in British English.</p>
        </div>
      </footer>
    </div>
  );
}
