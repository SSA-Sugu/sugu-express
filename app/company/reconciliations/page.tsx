import { AuthDenied, EmptyState } from "@/components/ui";
import { Banknote } from "lucide-react";
import ReconciliationView from "@/components/company/reconciliation-view";
import { requireCompanyManager } from "@/lib/sugu/manager/guard";
import { getReconciliations } from "@/lib/sugu/manager/queries";
import { formatXof } from "@/lib/sugu/format";

export const metadata = { title: "Rapprochement des espèces" };

/**
 * app/company/reconciliations/page.tsx
 * Rapprochement des espèces collectées par les coursiers (W-07, FR-14, BR-14).
 *
 * Sugu Express ne détient pas les espèces : la société encaisse puis rapproche
 * le montant remis par chaque coursier. Toute différence exige un motif, et le
 * résultat est audité (qui, quand, combien).
 */
export default async function ReconciliationsPage() {
  const auth = await requireCompanyManager();
  if (!auth.ok) return <AuthDenied title="Rapprochement des espèces" />;

  const rows = await getReconciliations(auth.companyId);
  const due = rows.filter((r) => r.status === "due");
  const discrepancies = rows.filter((r) => r.status === "discrepancy");
  const totalDue = due.reduce((sum, r) => sum + r.expectedAmount, 0);

  return (
    <main className="mx-auto w-full max-w-[1280px] px-4 py-8 sm:px-8">
      <header className="mb-8 animate-fade-up">
        <p className="text-caption font-semibold uppercase tracking-wide text-primary">
          Contrôle des encaissements
        </p>
        <h1 className="mt-1 text-h1 text-ink">Rapprochement des espèces</h1>
        <p className="mt-1 text-sm text-ink-soft">
          Chaque livraison encaissée en espèces crée une ligne à rapprocher. Saisissez le montant
          réellement remis par le coursier : tout écart exige un motif.
        </p>
      </header>

      <section aria-label="Indicateurs de rapprochement" className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-3xl border border-border bg-surface p-5 shadow-card">
          <p className="text-caption font-semibold uppercase tracking-wide text-ink-soft">
            Lignes à rapprocher
          </p>
          <p className="mt-2 text-3xl font-bold tabular-nums text-ink">{due.length}</p>
        </div>
        <div className="rounded-3xl bg-forest p-5 text-white shadow-lift">
          <p className="text-caption font-semibold uppercase tracking-wide text-white/75">
            Montant attendu
          </p>
          <p className="mt-2 text-3xl font-bold tabular-nums">{formatXof(totalDue)}</p>
        </div>
        <div className="rounded-3xl border border-border bg-surface p-5 shadow-card">
          <p className="text-caption font-semibold uppercase tracking-wide text-ink-soft">
            Écarts signalés
          </p>
          <p className="mt-2 text-3xl font-bold tabular-nums text-destructive">{discrepancies.length}</p>
        </div>
      </section>

      {rows.length === 0 ? (
        <EmptyState
          icon={Banknote}
          title="Aucune ligne à rapprocher"
          hint="Dès qu'un coursier confirme une livraison encaissée en espèces, le montant attendu apparaît ici."
        />
      ) : (
        <ReconciliationView rows={rows} />
      )}
    </main>
  );
}
