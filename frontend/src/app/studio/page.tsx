import React, { Suspense } from "react";
import { StudioWorkspace } from "@/components/StudioWorkspace";

export default function StudioPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-studio-bg font-mono text-xs text-zinc-400">
          Loading Sonovio Studio...
        </div>
      }
    >
      <StudioWorkspace />
    </Suspense>
  );
}
