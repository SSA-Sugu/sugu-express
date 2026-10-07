"use client";

/**
 * components/company/period-toggle.tsx
 * Sélecteur de période (7 jours / 30 jours / Tout) de la page Statistiques.
 * Navigation par URL (?period=…) — état porté par le serveur, aucun state client.
 */
import Link from "next/link";
import { cn } from "@/lib/utils";
import { PERIODS, type StatsPeriod } from "@/lib/sugu/manager/types";

export default function PeriodToggle({
  current,
  basePath = "/company/stats",
}: {
  current: StatsPeriod;
  basePath?: string;
}) {
  return (
    <div
      role="group"
      aria-label="Période des statistiques"
      className="inline-flex items-center rounded-full bg-mist p-1 shadow-inner"
    >
      {PERIODS.map(({ id, label }) => {
        const active = id === current;
        return (
          <Link
            key={id}
            href={id === "30d" ? basePath : `${basePath}?period=${id}`}
            scroll={false}
            aria-current={active ? "true" : undefined}
            className={cn(
              "rounded-full px-4 py-1.5 text-caption font-semibold transition-all active:scale-95",
              active ? "bg-white text-forest shadow-sm" : "text-ink-soft hover:text-forest"
            )}
          >
            {label}
          </Link>
        );
      })}
    </div>
  );
}
