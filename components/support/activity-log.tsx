/**
 * components/support/activity-log.tsx
 * Journal d'audit du Support (dev principal) : qui a fait quoi, sur quoi,
 * quand. Composant serveur (aucune interactivité).
 */
import { Badge, Card } from "@/components/ui";
import { AUDIT_ACTION_LABELS } from "@/lib/sugu/support/audit";
import { formatDate, formatTime } from "@/lib/sugu/format";
import type { AuditEntry } from "@/lib/sugu/support/types";

const TARGET_LABELS: Record<string, string> = {
  company: "Société",
  support_member: "Équipe",
  incident: "Litige",
  settings: "Réglages",
};

export default function ActivityLog({ entries }: { entries: AuditEntry[] }) {
  return (
    <Card className="divide-y divide-border">
      {entries.map((entry) => (
        <div key={entry.id} className="grid gap-1 px-5 py-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink">
              {AUDIT_ACTION_LABELS[entry.action] ?? entry.action}
              <Badge variant="secondary">{TARGET_LABELS[entry.targetType] ?? entry.targetType}</Badge>
            </p>
            <p className="text-caption tabular-nums text-ink-soft">
              {formatDate(entry.createdAt)} {formatTime(entry.createdAt)}
            </p>
          </div>
          <p className="text-sm text-ink">{entry.summary}</p>
          <p className="text-caption text-ink-soft">
            {entry.actorName} · {entry.actorRole === "support_admin" ? "Admin support" : "Dev principal"}
          </p>
        </div>
      ))}
    </Card>
  );
}
