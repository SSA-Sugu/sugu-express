import Link from "next/link";
import { History } from "lucide-react";
import ActivityLog from "@/components/support/activity-log";
import OwnerOnlyNotice from "@/components/support/owner-only-notice";
import { EmptyState } from "@/components/ui";
import { requireSupportOwner } from "@/lib/sugu/support/guard";
import { getAuditLog } from "@/lib/sugu/support/queries";
import { cn } from "@/lib/utils";

export const metadata = { title: "Journal — Support Sugu" };

const FILTERS = [
  { value: "", label: "Tout" },
  { value: "incident", label: "Litiges" },
  { value: "company", label: "Sociétés" },
  { value: "support_member", label: "Équipe" },
  { value: "settings", label: "Réglages" },
] as const;

/**
 * app/org/activity/page.tsx
 * Journal d'audit du Support — DEV PRINCIPAL uniquement : toute action
 * privilégiée (société, équipe, réglages, décisions de litige) avec acteur,
 * objet, motif et horodatage.
 */
export default async function ActivityPage({
  searchParams,
}: {
  searchParams: Promise<{ cible?: string }>;
}) {
  const auth = await requireSupportOwner();
  if (!auth.ok) return <OwnerOnlyNotice what="Le journal d'audit" />;

  const { cible = "" } = await searchParams;
  const all = await getAuditLog(300);
  const entries = cible ? all.filter((entry) => entry.targetType === cible) : all;

  return (
    <main className="mx-auto w-full max-w-[1280px] px-4 py-8 sm:px-8">
      <header className="mb-6 animate-fade-up">
        <p className="text-caption font-semibold uppercase tracking-wide text-primary">Sugu Operations</p>
        <h1 className="mt-1 text-h1 text-ink">Journal d&apos;activité</h1>
        <p className="mt-1 text-sm text-ink-soft">
          Qui a fait quoi, sur quoi, et quand. Les 300 dernières actions du support.
        </p>
      </header>

      <nav aria-label="Filtrer le journal" className="mb-5 flex flex-wrap gap-2">
        {FILTERS.map((item) => (
          <Link
            key={item.value || "all"}
            href={item.value ? `/org/activity?cible=${item.value}` : "/org/activity"}
            aria-current={cible === item.value ? "page" : undefined}
            className={cn(
              "flex min-h-8 items-center rounded-full border px-3.5 text-caption font-semibold transition-all active:scale-[0.97]",
              cible === item.value
                ? "border-forest bg-forest text-white"
                : "border-border bg-surface text-ink-soft hover:bg-sand"
            )}
          >
            {item.label}
          </Link>
        ))}
      </nav>

      {entries.length === 0 ? (
        <EmptyState
          icon={History}
          title="Aucune activité enregistrée"
          hint="Les actions du support (création de société, décisions de litige…) apparaîtront ici."
        />
      ) : (
        <ActivityLog entries={entries} />
      )}
    </main>
  );
}
