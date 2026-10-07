import { Banknote, CheckCircle2, Motorbike, TrendingUp, Users } from "lucide-react";
import { AuthDenied, Badge, EmptyState } from "@/components/ui";
import PeriodToggle from "@/components/company/period-toggle";
import { formatXof, vehicleLabel } from "@/lib/sugu/format";
import { requireCompanyManager } from "@/lib/sugu/manager/guard";
import { getCourierRatings, getManagerStats } from "@/lib/sugu/manager/queries";
import type { StatsPeriod } from "@/lib/sugu/manager/types";

export const metadata = { title: "Statistiques" };

/** « 4,5/5 (12) » — « — » tant qu'aucune note n'a été reçue (FR-16). */
function formatRating(rating: { average: number | null; count: number } | undefined): string {
  if (!rating || rating.average == null) return "—";
  return `${rating.average.toLocaleString("fr-FR", { maximumFractionDigits: 1 })}/5 (${rating.count})`;
}

export default async function CompanyStatsPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string }>;
}) {
  const auth = await requireCompanyManager();
  if (!auth.ok) return <AuthDenied title="Statistiques" />;

  const { period: rawPeriod } = await searchParams;
  const period: StatsPeriod = rawPeriod === "7d" || rawPeriod === "all" ? rawPeriod : "30d";

  const [metrics, ratings] = await Promise.all([
    getManagerStats(auth.companyId, period),
    getCourierRatings(auth.companyId),
  ]);
  // Note client moyenne par coursier (FR-16) — jamais publique, visible par la
  // seule société employeuse.
  const ratingByEmployee = new Map(ratings.map((r) => [r.employeeId, r]));

  return (
    <main className="mx-auto w-full max-w-[1280px] px-4 py-8 sm:px-8">
      {/* En-tête + sélecteur de période */}
      <header className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="animate-fade-up">
          <h1 className="text-h1 text-ink">Statistiques</h1>
          <p className="mt-1 text-sm text-ink-soft">
            Performances et activité de votre flotte de livraison.
          </p>
        </div>
        <div className="shrink-0">
          <PeriodToggle current={period} />
        </div>
      </header>

      {/* Indicateurs clés */}
      <section
        className="mb-10 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
        aria-label="Indicateurs clés"
      >
        <div className="rounded-3xl border border-border bg-surface p-5 shadow-card transition-all hover:shadow-lift">
          <div className="flex items-center justify-between gap-2">
            <p className="text-caption font-semibold uppercase tracking-wide text-ink-soft">
              Courses complétées
            </p>
            <span className="flex size-9 items-center justify-center rounded-xl bg-sand text-primary">
              <CheckCircle2 className="size-4" strokeWidth={2} />
            </span>
          </div>
          <p className="mt-3 text-3xl font-bold tabular-nums text-ink">{metrics.completedCount}</p>
          <p className="mt-1 text-xs text-ink-soft">Livraisons menées à terme</p>
        </div>

        <div className="rounded-3xl border border-border bg-surface p-5 shadow-card transition-all hover:shadow-lift">
          <div className="flex items-center justify-between gap-2">
            <p className="text-caption font-semibold uppercase tracking-wide text-ink-soft">
              Taux de succès
            </p>
            <span className="flex size-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
              <TrendingUp className="size-4" strokeWidth={2} />
            </span>
          </div>
          <p className="mt-3 text-3xl font-bold tabular-nums text-emerald-700">
            {metrics.successRate}%
          </p>
          <p className="mt-1 text-xs text-ink-soft">Courses abouties sur courses engagées</p>
        </div>

        <div className="rounded-3xl bg-forest p-5 text-white shadow-lift">
          <div className="flex items-center justify-between gap-2">
            <p className="text-caption font-semibold uppercase tracking-wide text-white/75">
              Revenu net des frais
            </p>
            <span className="flex size-9 items-center justify-center rounded-xl bg-white/15 text-white">
              <Banknote className="size-4" strokeWidth={2} />
            </span>
          </div>
          <p className="mt-3 text-3xl font-bold tabular-nums text-white">
            {formatXof(metrics.revenueXof)}
          </p>
          <p className="mt-1 text-xs text-white/75">
            Frais encaissés, moins la commission plateforme
          </p>
        </div>

        <div className="rounded-3xl border border-border bg-surface p-5 shadow-card transition-all hover:shadow-lift">
          <div className="flex items-center justify-between gap-2">
            <p className="text-caption font-semibold uppercase tracking-wide text-ink-soft">
              Moyenne par course
            </p>
            <span className="flex size-9 items-center justify-center rounded-xl bg-sand text-primary">
              <Motorbike className="size-4" strokeWidth={2} />
            </span>
          </div>
          <p className="mt-3 text-3xl font-bold tabular-nums text-ink">
            {formatXof(metrics.averagePerRunXof)}
          </p>
          <p className="mt-1 text-xs text-ink-soft">Revenu net moyen par livraison validée</p>
        </div>
      </section>

      {/* Activité par coursier */}
      <section aria-labelledby="courier-ranking-title" className="flex flex-col gap-4">
        <div>
          <h2 id="courier-ranking-title" className="text-h3 text-ink">
            Activité par coursier
          </h2>
          <p className="text-sm text-ink-soft">
            Répartition des courses livrées et du revenu généré par équipier sur la période choisie.
          </p>
        </div>

        {metrics.couriers.length === 0 ? (
          <EmptyState
            icon={Users}
            title="Aucun coursier enregistré"
            hint="Ajoutez des équipiers dans la section Équipe pour suivre leur activité ici."
          />
        ) : (
          <div className="overflow-hidden rounded-3xl border border-border bg-surface shadow-card">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <caption className="sr-only">
                  Activité par coursier sur la période sélectionnée
                </caption>
                <thead>
                  <tr className="border-b border-border bg-mist/50 text-caption font-semibold uppercase tracking-wider text-ink-soft">
                    <th scope="col" className="px-5 py-3.5">Équipier</th>
                    <th scope="col" className="px-5 py-3.5">Véhicule</th>
                    <th scope="col" className="px-5 py-3.5 text-right">Courses livrées</th>
                    <th scope="col" className="px-5 py-3.5 text-center">Note client</th>
                    <th scope="col" className="px-5 py-3.5 text-right">Revenu généré</th>
                    <th scope="col" className="px-5 py-3.5 text-center">Disponibilité</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {metrics.couriers.map((courier) => (
                    <tr key={courier.id} className="transition-colors hover:bg-mist/30">
                      <th scope="row" className="px-5 py-4 text-left font-semibold text-ink">
                        <div className="flex items-center gap-3">
                          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-sand text-xs font-bold text-primary">
                            {courier.name.charAt(0).toUpperCase()}
                          </span>
                          <span>{courier.name}</span>
                        </div>
                      </th>
                      <td className="px-5 py-4 text-ink-soft">
                        {vehicleLabel(courier.vehicle_type)}
                      </td>
                      <td className="px-5 py-4 text-right font-bold tabular-nums text-ink">
                        {courier.completedRuns}
                      </td>
                      <td className="px-5 py-4 text-center tabular-nums text-ink-soft">
                        {formatRating(ratingByEmployee.get(courier.id))}
                      </td>
                      <td className="px-5 py-4 text-right font-bold tabular-nums text-forest">
                        {formatXof(courier.revenueXof)}
                      </td>
                      <td className="px-5 py-4 text-center">
                        <Badge
                          variant={
                            courier.active ? (courier.available ? "success" : "warning") : "secondary"
                          }
                        >
                          {courier.active
                            ? courier.available
                              ? "Disponible"
                              : "En mission"
                            : "Inactif"}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </main>
  );
}
