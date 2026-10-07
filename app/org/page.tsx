import { Building2, CheckCircle2, Inbox } from "lucide-react";
import { Card, EmptyState } from "@/components/ui";
import IncidentsView from "@/components/support/incidents-view";
import CompaniesView from "@/components/support/companies-view";
import { requireSupport } from "@/lib/sugu/support/guard";
import { sweepExpiredOffersGlobal, sweepPendingDispatch } from "@/lib/sugu/dispatch";
import { getCompaniesForSupport, getSupportQueue } from "@/lib/sugu/support/queries";
import { INCIDENT_TYPE_LABELS } from "@/lib/sugu/employee/types";
import { formatRelative, shortId } from "@/lib/sugu/format";

export const metadata = { title: "Support Sugu" };

/**
 * app/org/page.tsx
 * Console Support Sugu — périmètre MVP du PRD :
 *   1. incidents à traiter (OTP épuisé à libérer/bloquer, retours à confirmer) ;
 *   2. historique des incidents résolus (audit : qui, quand, pourquoi) ;
 *   3. supervision des sociétés (approbation/suspension = éligibilité dispatch).
 */
export default async function SupportPage() {
  const auth = await requireSupport();
  if (!auth.ok) return null; // le layout rend déjà « Accès refusé »

  // Le Support est la surface de dernier recours : c'est aussi lui qui fait
  // avancer la file de dispatch quand aucune société n'est connectée
  // (admission des commandes payées + expiration des offres — BR-05).
  await sweepPendingDispatch();
  await sweepExpiredOffersGlobal();

  const [queue, companies] = await Promise.all([getSupportQueue(), getCompaniesForSupport()]);
  const awaiting = queue.open.filter((i) => i.awaitingOtpDecision || i.awaitingMerchantConfirm);
  const watched = queue.open.filter((i) => !i.awaitingOtpDecision && !i.awaitingMerchantConfirm);

  return (
    <main className="mx-auto w-full max-w-[1280px] px-4 py-8 sm:px-8">
      <header className="mb-8 animate-fade-up">
        <p className="text-caption font-semibold uppercase tracking-wide text-primary">
          Sugu Operations
        </p>
        <h1 className="mt-1 text-h1 text-ink">Console de support</h1>
        <p className="mt-1 text-sm text-ink-soft">
          Résolution des incidents de livraison et supervision des sociétés. Toute décision est
          journalisée avec son motif : le paiement d&apos;un marchand ne peut pas être libéré sans
          trace.
        </p>
      </header>

      <section aria-labelledby="awaiting-title" className="mb-10">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id="awaiting-title" className="text-h3 text-ink">
              Décisions en attente
            </h2>
            <p className="text-sm text-ink-soft">
              OTP épuisé (libérer ou bloquer) et retours marchand à confirmer.
            </p>
          </div>
          {awaiting.length > 0 ? (
            <span className="rounded-full bg-destructive/10 px-3 py-1 text-caption font-bold text-destructive">
              {awaiting.length} à traiter
            </span>
          ) : null}
        </div>

        {awaiting.length === 0 ? (
          <EmptyState
            icon={CheckCircle2}
            title="Aucune décision en attente"
            hint="Les livraisons bloquées par un OTP épuisé ou un retour marchand en attente de confirmation apparaîtront ici."
          />
        ) : (
          <IncidentsView incidents={awaiting} />
        )}
      </section>

      {watched.length > 0 ? (
        <section aria-labelledby="watched-title" className="mb-10">
          <div className="mb-4">
            <h2 id="watched-title" className="text-h3 text-ink">
              Incidents suivis par les sociétés
            </h2>
            <p className="text-sm text-ink-soft">
              Signalements en cours de traitement par la société de livraison — aucune action Support
              requise pour l&apos;instant.
            </p>
          </div>
          <Card className="divide-y divide-border">
            {watched.map((incident) => (
              <div
                key={incident.id}
                className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5"
              >
                <p className="min-w-0 text-sm font-semibold text-ink">
                  {INCIDENT_TYPE_LABELS[incident.incidentType]}
                  <span className="ml-2 font-mono text-xs font-bold text-ink-soft">
                    {incident.orderRef}
                  </span>
                </p>
                <p className="text-caption text-ink-soft">
                  {incident.companyName ?? "—"} · {formatRelative(incident.createdAt)}
                </p>
              </div>
            ))}
          </Card>
        </section>
      ) : null}

      <section aria-labelledby="companies-title" className="mb-10">
        <div className="mb-4">
          <h2 id="companies-title" className="text-h3 text-ink">
            Sociétés de livraison
          </h2>
          <p className="text-sm text-ink-soft">
            Approuver une société la rend éligible aux offres ; la suspendre l&apos;en retire
            immédiatement.
          </p>
        </div>
        {companies.length === 0 ? (
          <EmptyState
            icon={Building2}
            title="Aucune société enregistrée"
            hint="Les sociétés de livraison apparaissent ici dès leur création."
          />
        ) : (
          <CompaniesView companies={companies} />
        )}
      </section>

      <section aria-labelledby="history-title">
        <div className="mb-4 flex items-center gap-2">
          <Inbox className="size-4 text-primary" />
          <h2 id="history-title" className="text-h3 text-ink">
            Historique des résolutions
          </h2>
        </div>
        {queue.resolved.length === 0 ? (
          <p className="rounded-2xl bg-mist px-4 py-3 text-caption text-ink-soft">
            Aucune résolution enregistrée pour l&apos;instant.
          </p>
        ) : (
          <Card className="divide-y divide-border">
            {queue.resolved.slice(0, 15).map((incident) => (
              <div key={incident.id} className="grid gap-1 px-5 py-3.5">
                <p className="text-sm font-semibold text-ink">
                  {INCIDENT_TYPE_LABELS[incident.incidentType]}
                  <span className="ml-2 font-mono text-xs font-bold text-ink-soft">
                    #{shortId(incident.deliveryId)}
                  </span>
                </p>
                <p className="text-caption text-ink-soft">
                  {incident.resolutionNote ?? "Résolu"} · {formatRelative(incident.resolvedAt)}
                </p>
              </div>
            ))}
          </Card>
        )}
      </section>
    </main>
  );
}
