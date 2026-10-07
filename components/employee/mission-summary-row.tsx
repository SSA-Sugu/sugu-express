/**
 * components/employee/mission-summary-row.tsx
 * Ligne compacte d'historique / file d'attente de missions — réutilisée par
 * « Missions récentes » (page Missions) et « Livraisons récentes » (Profil).
 * Affichage sobre : référence, marchand → client, date, issue, montant réel.
 */
import { ChevronRight } from "lucide-react";
import type { MissionSummary } from "@/lib/sugu/employee/types";
import { MISSION_STEP_LABELS } from "@/lib/sugu/employee/types";
import { formatDate, formatXof } from "@/lib/sugu/format";
import { Badge } from "@/components/ui";

export default function MissionSummaryRow({ mission }: { mission: MissionSummary }) {
  const done = mission.status === "delivered" || mission.status === "closed";
  return (
    <div className="flex w-full min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5 overflow-hidden rounded-2xl border border-border bg-surface px-3 py-3 shadow-card sm:gap-x-3 sm:px-4">
      <div className="min-w-0 flex-1 basis-40">
        <p className="flex min-w-0 items-center gap-2 text-sm font-semibold text-ink">
          <span className="shrink-0">{mission.orderRef}</span>
          <span className="min-w-0 flex-1 truncate font-normal text-ink-soft">
            {mission.merchantName} → {mission.recipientFirstName}
          </span>
        </p>
        <p className="mt-0.5 truncate text-caption text-ink-soft">{formatDate(mission.at)}</p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {mission.fee != null ? (
          <span className="shrink-0 whitespace-nowrap text-caption font-semibold text-ink">{formatXof(mission.fee)}</span>
        ) : null}
        <Badge variant={done ? "success" : "secondary"} className="max-w-[52vw] truncate sm:max-w-[200px]">{MISSION_STEP_LABELS[mission.step]}</Badge>
        <ChevronRight aria-hidden className="size-4 shrink-0 text-ink-soft/50" />
      </div>
    </div>
  );
}
