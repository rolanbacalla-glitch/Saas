import React from "react";
import { CoastalArtwork } from "@/components/CoastalArtwork";

interface AtmosphericBackgroundProps {
  variant?: "hero" | "studio";
}

/**
 * Multi-layered atmospheric dark-mode background for Sonovio:
 * 1. Subtle coastal cinema silhouette (hero only)
 * 2. Desaturated multi-stop radial mesh gradients (warm ember + slate mist)
 * 3. Faint 48px studio grid masked radially
 * 4. Pure SVG 16mm film grain overlay to eliminate 8-bit gradient banding
 * 5. Central vignette to preserve WCAG text contrast
 */
export function AtmosphericBackground({
  variant = "hero",
}: AtmosphericBackgroundProps) {
  const isHero = variant === "hero";

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-studio-bg"
    >
      {/* Layer 1: Soft atmospheric coastal backdrop on hero */}
      {isHero && (
        <div className="absolute inset-x-0 top-0 h-[780px] overflow-hidden">
          <CoastalArtwork
            variant="coastal"
            className="h-full w-full scale-105 opacity-[0.22] blur-[3px]"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-studio-bg/55 via-studio-bg/75 to-studio-bg" />
        </div>
      )}

      {/* Layer 2: GPU-accelerated ambient mesh glow */}
      <div
        className={`absolute -top-40 left-1/2 h-[640px] w-[1100px] -translate-x-1/2 rounded-full blur-3xl will-change-transform ${
          isHero
            ? "animate-ambient-drift bg-[radial-gradient(ellipse_at_center,rgba(249,93,22,0.16)_0%,rgba(180,83,9,0.08)_40%,transparent_72%)]"
            : "bg-[radial-gradient(ellipse_at_center,rgba(249,93,22,0.08)_0%,rgba(30,41,59,0.06)_45%,transparent_72%)]"
        }`}
      />

      {/* Secondary slate-teal mist (upper-left) */}
      <div
        className={`absolute -left-32 -top-24 h-[460px] w-[560px] rounded-full blur-3xl ${
          isHero
            ? "bg-[radial-gradient(circle,rgba(30,58,74,0.26)_0%,transparent_70%)]"
            : "bg-[radial-gradient(circle,rgba(30,58,74,0.12)_0%,transparent_70%)]"
        }`}
      />

      {/* Secondary warm amber accent (upper-right) */}
      <div
        className={`absolute -right-32 top-16 h-[420px] w-[520px] rounded-full blur-3xl ${
          isHero
            ? "bg-[radial-gradient(circle,rgba(249,93,22,0.1)_0%,transparent_70%)]"
            : "bg-[radial-gradient(circle,rgba(249,93,22,0.05)_0%,transparent_70%)]"
        }`}
      />

      {/* Layer 3: Subtle 48px studio engineering grid with radial mask */}
      <div
        className="absolute inset-0 opacity-[0.35] [mask-image:radial-gradient(ellipse_75%_55%_at_50%_18%,#000_25%,transparent_100%)]"
        style={{
          backgroundImage:
            "linear-gradient(to right, rgba(255,255,255,0.03) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.03) 1px, transparent 1px)",
          backgroundSize: "48px 48px",
        }}
      />

      {/* Layer 4: 16mm dithered film grain (pure SVG data URI, zero banding) */}
      <div
        className="absolute inset-0 opacity-[0.04] mix-blend-overlay"
        style={{
          backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.82' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E")`,
          backgroundRepeat: "repeat",
        }}
      />

      {/* Layer 5: Central readability vignette */}
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_30%,transparent_25%,rgba(11,11,13,0.72)_100%)]" />
    </div>
  );
}
