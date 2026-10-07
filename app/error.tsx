"use client";

import { AlertTriangle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui";

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="grid min-h-dvh place-items-center bg-canvas px-4 py-10">
      <div className="w-full max-w-md animate-fade-up rounded-3xl border border-border bg-surface p-8 text-center shadow-card">
        <span className="mb-4 inline-flex size-12 items-center justify-center rounded-2xl bg-red-50 text-red-600">
          <AlertTriangle className="size-6" />
        </span>
        <h1 className="text-h2 text-ink">Un problème est survenu</h1>
        <p className="mt-1 text-sm text-ink-soft">
          Une erreur inattendue s&apos;est produite. Vous pouvez réessayer.
        </p>
        <p className="mt-4 whitespace-pre-wrap rounded-xl border border-border bg-mist p-3 text-left font-mono text-xs text-ink-soft">
          {error.message || "Erreur inattendue lors de l'exécution."}
        </p>
        <Button onClick={reset} className="mt-6 w-full">
          <RefreshCw className="size-4" />
          Réessayer
        </Button>
      </div>
    </div>
  );
}
