"use client";

/**
 * components/employee/sync-manager.tsx
 * Rejoue la file hors-ligne (lib/pwa/outbox.ts) au retour du réseau. Sans UI
 * propre (le bandeau de OfflineBanner rend la progression visible) : au
 * premier événement « online » — et au montage si la file n'est pas vide —
 * les actions sont renvoyées DANS L'ORDRE via les mêmes Server Actions qu'en
 * ligne (mêmes validations serveur). Un échec arrête la vidange pour
 * préserver l'ordre des jalons ; le prochain « online » réessaiera.
 */
import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { advanceMission } from "@/lib/sugu/employee/actions";
import { listOutbox, removeOutbox } from "@/lib/pwa/outbox";

export default function SyncManager() {
  const router = useRouter();
  const draining = useRef(false);

  useEffect(() => {
    async function drain() {
      if (draining.current || !navigator.onLine) return;
      draining.current = true;
      try {
        let synced = 0;
        for (const entry of listOutbox()) {
          if (entry.action !== "advanceMission") {
            removeOutbox(entry.id);
            continue;
          }
          const result = await advanceMission(entry.deliveryId, entry.checkpoint);
          if (!result.ok) break; // on conserve l'entrée et on réessaiera plus tard
          removeOutbox(entry.id);
          synced += 1;
        }
        if (synced > 0) router.refresh();
      } finally {
        draining.current = false;
      }
    }

    drain();
    window.addEventListener("online", drain);
    return () => window.removeEventListener("online", drain);
  }, [router]);

  return null;
}
