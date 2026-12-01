import React from "react";

export type ArtworkVariant =
  | "coastal"
  | "shibuya"
  | "basement"
  | "nordic"
  | "cliff";

interface CoastalArtworkProps {
  variant?: ArtworkVariant;
  className?: string;
  subtitle?: string;
}

export function CoastalArtwork({
  variant = "coastal",
  className = "",
  subtitle,
}: CoastalArtworkProps) {
  if (variant === "shibuya") {
    return (
      <div
        className={`relative overflow-hidden bg-gradient-to-br from-zinc-900 via-slate-900 to-amber-950/60 ${className}`}
      >
        <svg
          viewBox="0 0 400 225"
          className="h-full w-full object-cover"
          preserveAspectRatio="xMidYMid slice"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="shibuyaSky" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#0f172a" />
              <stop offset="65%" stopColor="#1e1b2e" />
              <stop offset="100%" stopColor="#2d1a14" />
            </linearGradient>
            <linearGradient id="wetRoad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#18181f" />
              <stop offset="100%" stopColor="#09090b" />
            </linearGradient>
          </defs>
          <rect width="400" height="225" fill="url(#shibuyaSky)" />
          {/* City buildings */}
          <rect x="20" y="25" width="65" height="145" fill="#13131a" />
          <rect x="92" y="45" width="48" height="125" fill="#171721" />
          <rect x="255" y="18" width="62" height="152" fill="#121218" />
          <rect x="322" y="40" width="58" height="130" fill="#171720" />
          {/* Neon signs */}
          <rect x="34" y="50" width="16" height="44" rx="2" fill="#f95d16" fillOpacity="0.82" />
          <rect x="58" y="65" width="12" height="32" rx="2" fill="#38bdf8" fillOpacity="0.65" />
          <rect x="268" y="42" width="18" height="52" rx="2" fill="#fb923c" fillOpacity="0.75" />
          <rect x="292" y="72" width="14" height="28" rx="2" fill="#f43f5e" fillOpacity="0.6" />
          {/* Wet street */}
          <polygon points="140,170 260,170 360,225 40,225" fill="url(#wetRoad)" />
          {/* Street reflections */}
          <ellipse cx="165" cy="198" rx="22" ry="3" fill="#f95d16" fillOpacity="0.35" />
          <ellipse cx="225" cy="204" rx="26" ry="3" fill="#38bdf8" fillOpacity="0.28" />
          {/* Silhouette */}
          <circle cx="200" cy="156" r="5" fill="#09090b" />
          <path d="M193 163 C193 160, 207 160, 207 163 L209 190 L191 190 Z" fill="#09090b" />
        </svg>
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/20" />
      </div>
    );
  }

  if (variant === "basement") {
    return (
      <div
        className={`relative overflow-hidden bg-gradient-to-br from-stone-950 via-amber-950/50 to-zinc-950 ${className}`}
      >
        <svg
          viewBox="0 0 400 225"
          className="h-full w-full object-cover"
          preserveAspectRatio="xMidYMid slice"
          aria-hidden="true"
        >
          <defs>
            <radialGradient id="tungsten" cx="50%" cy="35%" r="60%">
              <stop offset="0%" stopColor="#f59e0b" stopOpacity="0.45" />
              <stop offset="55%" stopColor="#78350f" stopOpacity="0.2" />
              <stop offset="100%" stopColor="#09090b" stopOpacity="1" />
            </radialGradient>
          </defs>
          <rect width="400" height="225" fill="#14110f" />
          <rect width="400" height="225" fill="url(#tungsten)" />
          {/* Overhead studio lamps */}
          <circle cx="140" cy="36" r="14" fill="#fbbf24" fillOpacity="0.35" />
          <circle cx="140" cy="36" r="4" fill="#fef3c7" />
          <circle cx="265" cy="40" r="12" fill="#f97316" fillOpacity="0.3" />
          <circle cx="265" cy="40" r="3.5" fill="#fed7aa" />
          {/* Upright bass / instruments silhouettes */}
          <ellipse cx="115" cy="148" rx="18" ry="34" fill="#1c1917" />
          <rect x="113" y="88" width="4" height="50" fill="#292524" />
          {/* Drum kit */}
          <circle cx="205" cy="158" r="24" fill="#1c1917" stroke="#57534e" strokeWidth="2" />
          <ellipse cx="175" cy="128" rx="18" ry="3" fill="#a8a29e" fillOpacity="0.6" />
          <ellipse cx="235" cy="125" rx="20" ry="3" fill="#a8a29e" fillOpacity="0.6" />
          {/* Keys player */}
          <rect x="278" y="142" width="70" height="12" rx="2" fill="#292524" />
          <rect x="285" y="154" width="4" height="36" fill="#1c1917" />
          <rect x="336" y="154" width="4" height="36" fill="#1c1917" />
        </svg>
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/20" />
      </div>
    );
  }

  if (variant === "nordic") {
    return (
      <div
        className={`relative overflow-hidden bg-gradient-to-b from-slate-800 via-slate-900 to-zinc-950 ${className}`}
      >
        <svg
          viewBox="0 0 400 225"
          className="h-full w-full object-cover"
          preserveAspectRatio="xMidYMid slice"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="nordicSky" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#334155" />
              <stop offset="55%" stopColor="#64748b" />
              <stop offset="100%" stopColor="#1e293b" />
            </linearGradient>
          </defs>
          <rect width="400" height="225" fill="url(#nordicSky)" />
          {/* Fjord mountains */}
          <polygon points="0,130 95,58 185,130" fill="#1e293b" />
          <polygon points="150,130 275,46 400,130" fill="#0f172a" />
          {/* Mist band */}
          <rect x="0" y="118" width="400" height="18" fill="#cbd5e1" fillOpacity="0.18" />
          {/* Mirror lake */}
          <rect x="0" y="130" width="400" height="95" fill="#1e293b" />
          <polygon points="0,130 95,195 185,130" fill="#0f172a" fillOpacity="0.45" />
          <polygon points="150,130 275,205 400,130" fill="#020617" fillOpacity="0.5" />
        </svg>
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/15" />
      </div>
    );
  }

  if (variant === "cliff") {
    return (
      <div
        className={`relative overflow-hidden bg-gradient-to-b from-slate-800 via-stone-800 to-zinc-950 ${className}`}
      >
        <svg
          viewBox="0 0 400 225"
          className="h-full w-full object-cover"
          preserveAspectRatio="xMidYMid slice"
          aria-hidden="true"
        >
          <rect width="400" height="225" fill="#1e293b" />
          <rect x="0" y="115" width="400" height="110" fill="#0f172a" />
          <polygon points="0,40 165,95 140,225 0,225" fill="#292524" />
          <path d="M140 140 Q230 135 400 145 L400 155 Q230 145 140 150 Z" fill="#cbd5e1" fillOpacity="0.18" />
        </svg>
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-black/10" />
      </div>
    );
  }

  // Default: "coastal" — Pacific coastal highway at golden hour with vintage station wagon
  return (
    <div
      className={`relative overflow-hidden bg-gradient-to-b from-slate-800 via-stone-800 to-zinc-950 ${className}`}
    >
      <svg
        viewBox="0 0 800 450"
        className="h-full w-full object-cover"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="coastalSky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#2b3340" />
            <stop offset="45%" stopColor="#6a655e" />
            <stop offset="78%" stopColor="#a68a64" />
            <stop offset="100%" stopColor="#262423" />
          </linearGradient>
          <linearGradient id="coastalSea" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#22303c" />
            <stop offset="100%" stopColor="#0f172a" />
          </linearGradient>
          <linearGradient id="coastalRoad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#3f3f46" />
            <stop offset="100%" stopColor="#18181b" />
          </linearGradient>
        </defs>

        {/* Sky & golden mist */}
        <rect width="800" height="450" fill="url(#coastalSky)" />
        {/* Ocean */}
        <rect x="0" y="210" width="480" height="240" fill="url(#coastalSea)" />
        {/* Sea foam / waves */}
        <path d="M40 285 Q140 278 230 290" stroke="#cbd5e1" strokeWidth="3" strokeOpacity="0.25" fill="none" />
        <path d="M90 325 Q190 318 280 332" stroke="#cbd5e1" strokeWidth="2.5" strokeOpacity="0.18" fill="none" />

        {/* Distant headlands */}
        <polygon points="0,210 110,165 215,210" fill="#3a4046" fillOpacity="0.65" />
        <polygon points="120,210 265,142 390,210" fill="#2c3135" fillOpacity="0.8" />

        {/* Right coastal cliffs */}
        <polygon points="410,450 455,210 610,120 800,60 800,450" fill="#2b2622" />
        <polygon points="480,450 540,240 695,165 800,140 800,450" fill="#1e1b18" />

        {/* Winding coastal highway */}
        <path
          d="M 220 450 C 260 355, 360 305, 470 258 L 545 268 C 445 318, 395 375, 425 450 Z"
          fill="url(#coastalRoad)"
        />
        {/* Road yellow dashed centreline */}
        <path
          d="M 325 445 C 350 365, 415 315, 505 264"
          stroke="#eab308"
          strokeWidth="3"
          strokeDasharray="12 10"
          strokeOpacity="0.65"
          fill="none"
        />

        {/* Vintage cream station wagon */}
        <g transform="translate(360, 290)">
          {/* Shadow */}
          <ellipse cx="64" cy="52" rx="62" ry="9" fill="#09090b" fillOpacity="0.65" />
          {/* Body */}
          <path
            d="M 8 34 L 16 14 L 54 12 L 88 14 L 114 26 L 118 42 L 6 42 Z"
            fill="#d6cfc2"
          />
          {/* Windows */}
          <path d="M 20 17 L 50 15 L 50 26 L 16 26 Z" fill="#1e293b" />
          <path d="M 55 15 L 84 17 L 95 26 L 55 26 Z" fill="#1e293b" />
          {/* Trim */}
          <rect x="8" y="33" width="108" height="3" fill="#78716c" />
          {/* Tail lights */}
          <rect x="6" y="28" width="5" height="7" rx="1" fill="#f95d16" />
          {/* Wheels */}
          <circle cx="28" cy="43" r="9" fill="#18181b" stroke="#52525b" strokeWidth="2" />
          <circle cx="94" cy="43" r="9" fill="#18181b" stroke="#52525b" strokeWidth="2" />
        </g>

        {/* Atmospheric morning fog overlay */}
        <rect x="0" y="140" width="800" height="120" fill="#e2e8f0" fillOpacity="0.06" />
      </svg>

      {/* Film grain / vignette overlay */}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/80 via-black/10 to-black/25" />

      {subtitle && (
        <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center px-4">
          <span className="rounded-md bg-black/75 px-3 py-1 text-center text-[11px] font-medium text-zinc-100 backdrop-blur-sm sm:text-xs">
            &ldquo;{subtitle}&rdquo;
          </span>
        </div>
      )}
    </div>
  );
}
