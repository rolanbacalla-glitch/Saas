import React from "react";

interface SonovioLogoProps {
  className?: string;
  size?: "sm" | "md";
}

export function SonovioLogo({ className = "", size = "md" }: SonovioLogoProps) {
  const iconSize = size === "sm" ? "h-5 w-5" : "h-6 w-6";
  const textSize = size === "sm" ? "text-sm" : "text-base";

  return (
    <span className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <span
        className={`relative inline-flex items-center justify-center rounded-full bg-zinc-100 text-zinc-950 shadow-sm ${iconSize}`}
        aria-hidden="true"
      >
        <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none">
          <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.6" strokeOpacity="0.25" />
          <path
            d="M8.2 14.5C9.4 10.5 11.2 8.5 12 8.5C12.8 8.5 14.6 10.5 15.8 14.5"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
          <circle cx="12" cy="14.5" r="1.6" fill="#f95d16" />
        </svg>
      </span>
      <span className={`font-semibold tracking-tight text-zinc-100 ${textSize}`}>
        Sonovio
      </span>
    </span>
  );
}
