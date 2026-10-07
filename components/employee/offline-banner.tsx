"use client";

/**
 * components/employee/offline-banner.tsx
 * Indicateur de connectivité de la PWA livreur : visible hors-ligne, ou en
 * ligne quand des actions restent en attente de synchronisation. Règle
 * d'honnêteté : le bandeau ne prétend jamais qu'un point d'étape est parti —
 * il affiche l'état réel de la file (lib/pwa/outbox.ts).
 */
import { useEffect, useState } from "react";
import { CloudOff, RefreshCw } from "lucide-react";
import { outboxCount, subscribeOutbox } from "@/lib/pwa/outbox";
import { cn } from "@/lib/utils";

export default function OfflineBanner() {
  const [online, setOnline] = useState(true);
  const [pending, setPending] = useState(0);

  useEffect(() => {
    const refresh = () => {
      setOnline(navigator.onLine);
      setPending(outboxCount());
    };
    refresh();
    const unsubscribe = subscribeOutbox(refresh);
    window.addEventListener("online", refresh);
    window.addEventListener("offline", refresh);
    return () => {
      unsubscribe();
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", refresh);
    };
  }, []);

  if (online && pending === 0) return null;

  return (
    <div
      role="status"
      className={cn(
        "fixed inset-x-0 bottom-[calc(3.5rem_+_env(safe-area-inset-bottom))] z-40 mx-auto w-full max-w-[430px] px-4 pb-2",
        "pointer-events-none"
      )}
    >
      <div
        className={cn(
          "flex items-center gap-2.5 rounded-2xl px-4 py-3 text-sm font-semibold shadow-lift",
          online ? "bg-forest text-white" : "bg-ink text-white"
        )}
      >
        {online ? (
          <RefreshCw className="size-4 shrink-0 animate-pulse-soft" />
        ) : (
          <CloudOff className="size-4 shrink-0" />
        )}
        <span className="min-w-0 flex-1 truncate">
          {online
            ? pending > 1
              ? `Synchronisation de ${pending} actions…`
              : "Synchronisation en cours…"
            : pending > 0
              ? `Hors connexion — ${pending} action${pending > 1 ? "s" : ""} en attente`
              : "Hors connexion — les actions seront synchronisées"}
        </span>
      </div>
    </div>
  );
}
