"use client";

/**
 * components/employee/availability-toggle.tsx
 * Contrôle de disponibilité du coursier (« Disponible / Indisponible »).
 * Contrôle segmenté délibéré (pas de bascule accidentelle) : le choix est
 * explicite, avec état optimiste sûr — en cas d'échec serveur, l'état
 * précédent est restauré et l'erreur est remontée au visuel (opacité).
 */
import { useState, useTransition } from "react";
import { setAvailability } from "@/lib/sugu/employee/actions";
import { cn } from "@/lib/utils";

const OPTIONS = [
  { value: true, label: "Disponible" },
  { value: false, label: "Indisponible" },
] as const;

export default function AvailabilityToggle({ available }: { available: boolean }) {
  const [current, setCurrent] = useState(available);
  const [failed, setFailed] = useState(false);
  const [pending, startTransition] = useTransition();

  function select(next: boolean) {
    if (next === current || pending) return;
    const previous = current;
    setCurrent(next); // optimiste
    setFailed(false);
    startTransition(async () => {
      const result = await setAvailability(next);
      if (!result.ok) {
        setCurrent(previous); // retour sûr
        setFailed(true);
      }
    });
  }

  return (
    <div
      role="group"
      aria-label="Disponibilité"
      title={failed ? "Mise à jour impossible — réessayez" : undefined}
      className={cn(
        "flex shrink-0 items-center rounded-full border border-border bg-surface p-1 shadow-card transition-opacity",
        failed && "opacity-60"
      )}
    >
      {OPTIONS.map(({ value, label }) => {
        const active = current === value;
        return (
          <button
            key={label}
            type="button"
            aria-pressed={active}
            onClick={() => select(value)}
            disabled={pending}
            className={cn(
              "min-h-9 rounded-full px-3.5 text-caption font-semibold transition-all active:scale-95 disabled:opacity-60",
              active ? "bg-forest text-white shadow-sm" : "text-ink-soft hover:text-ink"
            )}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}
