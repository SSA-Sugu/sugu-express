import Link from "next/link";
import {
  ChevronRight,
  Inbox,
  MapPinned,
  Motorbike,
  ShieldAlert,
  ShieldCheck,
  TriangleAlert,
  Undo2,
  Users,
} from "lucide-react";
import { AuthDenied, Badge, Card, EmptyState } from "@/components/ui";
import DemandsList, { type AvailableEmployee } from "@/components/company/demands-list";
import { requireCompanyManager } from "@/lib/sugu/manager/guard";
import { sweepExpiredOffersGlobal, sweepPendingDispatch } from "@/lib/sugu/dispatch";
import {
  getCompanyIncidents,
  getCompanyStanding,
  getDeliveryRows,
  getFleet,
  getManagerCompany,
  toDeliveryRequests,
} from "@/lib/sugu/manager/queries";
import { INCIDENT_TYPE_LABELS } from "@/lib/sugu/employee/types";
import { formatRelative, vehicleLabel } from "@/lib/sugu/format";

export const metadata = { title: "Tableau de bord" };

/** Libellés français du statut d'approbation de la société (FR-02). */
const STANDING_LABELS: Record<string, { label: string; tone: "success" | "warning" | "destructive" }> = {
  approved: { label: "Société approuvée", tone: "success" },
  pending: { label: "Approbation en attente", tone: "warning" },
  suspended: { label: "Société suspendue", tone: "destructive" },
};

export default async function CompanyDashboardPage() {
  const auth = await requireCompanyManager();
  if (!auth.ok) return <AuthDenied title="Tableau de bord" />;

  // Moteur de dispatch paresseux (aucune dépendance à un ordonnanceur en MVP) :
  //   1. les commandes payées admises par la migration 006 sont en `requested`
  //      sans société → on lance leur premier tour de classement (W-02 → W-03) ;
  //   2. les offres dont la fenêtre de 2 min est dépassée avancent au rang
  //      suivant, toutes sociétés confondues (BR-05).
  // Les deux balayages sont bornés : la lecture de page reste rapide.
  await sweepPendingDispatch();
  await sweepExpiredOffersGlobal();

  const [company, fleet, rows, standing, incidents] = await Promise.all([
    getManagerCompany(auth.companyId),
    getFleet(auth.companyId),
    getDeliveryRows(auth.companyId),
    getCompanyStanding(auth.companyId),
    getCompanyIncidents(auth.companyId),
  ]);

  const requests = toDeliveryRequests(rows);
  const activeIncidents = incidents.filter((i) => i.incidentStatus !== "resolved");
  const standingMeta = STANDING_LABELS[standing.status] ?? STANDING_LABELS.pending;
  const activeCouriers = fleet.filter((e) => e.active);
  const availableCouriers = fleet.filter((e) => e.active && e.available);
  const busyCouriers = fleet.filter((e) => e.active && !e.available);

  const availableEmployees: AvailableEmployee[] = availableCouriers.map((e) => ({
    id: e.id,
    name: e.name,
    vehicle: vehicleLabel(e.vehicle_type),
  }));

  return (
    <main className="mx-auto w-full max-w-[1280px] px-4 py-8 sm:px-8">
      {/* En-tête de page */}
      <header className="mb-8 animate-fade-up">
        <p className="text-caption font-semibold uppercase tracking-wide text-primary">
          Tableau de bord
        </p>
        <h1 className="mt-1 text-h1 text-ink">{company.name}</h1>
        <p className="mt-1 text-sm text-ink-soft">
          Supervision des coursiers en service et attribution des demandes de livraison en temps réel.
        </p>
      </header>

      {/* Éligibilité de la société : approbation Sugu + zones de couverture
          (W-01, FR-02/03, BR-04). Sans société approuvée couvrant la course,
          aucune offre n'arrive — le gestionnaire doit le voir ici. */}
      <section aria-label="Éligibilité de la société" className="mb-8 animate-fade-up">
        <Card className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <div className="flex items-center gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-sand text-primary">
              <MapPinned className="size-5" strokeWidth={1.9} />
            </span>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-ink">{standingMeta.label}</p>
              <p className="text-caption text-ink-soft">
                {standing.zoneCount > 0
                  ? `${standing.zoneCount} zone${standing.zoneCount > 1 ? "s" : ""} de couverture déclarée${standing.zoneCount > 1 ? "s" : ""}`
                  : "Aucune zone de couverture déclarée — la société ne peut pas recevoir d'offres."}
              </p>
            </div>
          </div>
          <Badge variant={standingMeta.tone}>
            {standing.status === "approved" && standing.zoneCount > 0 ? "Éligible aux offres" : "Non éligible"}
          </Badge>
        </Card>
        {standing.status !== "approved" || standing.zoneCount === 0 ? (
          <p className="mt-2 flex items-center gap-1.5 text-caption font-medium text-ink-soft">
            <TriangleAlert className="size-3.5 shrink-0" />
            Contactez le support Sugu pour faire approuver la société et déclarer vos zones de couverture.
          </p>
        ) : null}
      </section>

      {/* Trois indicateurs principaux */}
      <section
        className="mb-10 grid grid-cols-1 gap-4 sm:grid-cols-3"
        aria-label="Indicateurs principaux"
      >
        {/* Coursiers */}
        <div className="flex flex-col justify-between rounded-3xl border border-border bg-surface p-5 shadow-card transition-all hover:shadow-lift">
          <div className="flex items-start justify-between gap-3">
            <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-sand text-primary">
              <Motorbike className="size-6" strokeWidth={1.9} />
            </span>
            <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700">
              En service
            </span>
          </div>
          <div className="mt-4">
            <p className="text-caption font-semibold uppercase tracking-wide text-ink-soft">
              Coursiers
            </p>
            <p className="mt-1 text-3xl font-bold tabular-nums text-ink">
              {activeCouriers.length}{" "}
              <span className="text-base font-normal text-ink-soft">actifs</span>
            </p>
            <p className="mt-1.5 flex items-center gap-2 text-xs text-ink-soft">
              <span className="font-semibold text-emerald-700">
                {availableCouriers.length} disponibles
              </span>
              <span aria-hidden>•</span>
              <span className="font-medium text-ink-soft">{busyCouriers.length} en mission</span>
            </p>
          </div>
        </div>

        {/* Demandes */}
        <div className="flex flex-col justify-between rounded-3xl border border-border bg-surface p-5 shadow-card transition-all hover:shadow-lift">
          <div className="flex items-start justify-between gap-3">
            <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-sand text-primary">
              <Inbox className="size-6" strokeWidth={1.9} />
            </span>
            {requests.length > 0 ? (
              <span className="animate-pulse-soft rounded-full bg-leaf-soft px-2.5 py-0.5 text-[11px] font-bold text-leaf-deep">
                Action requise
              </span>
            ) : (
              <span className="rounded-full bg-mist px-2.5 py-0.5 text-[11px] font-semibold text-ink-soft">
                À jour
              </span>
            )}
          </div>
          <div className="mt-4">
            <p className="text-caption font-semibold uppercase tracking-wide text-ink-soft">
              Demandes
            </p>
            <p className="mt-1 text-3xl font-bold tabular-nums text-ink">
              {requests.length}{" "}
              <span className="text-base font-normal text-ink-soft">en attente</span>
            </p>
            <p className="mt-1.5 text-xs text-ink-soft">
              {requests.length > 0
                ? "Demandes prêtes à être attribuées à vos coursiers"
                : "Toutes les demandes ont été traitées"}
            </p>
          </div>
        </div>

        {/* Équipe (lien vers la gestion de flotte) */}
        <Link
          href="/company/employees"
          className="group flex flex-col justify-between rounded-3xl border-2 border-primary/20 bg-surface p-5 shadow-card transition-all hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-lift active:scale-[0.98]"
        >
          <div className="flex items-start justify-between gap-3">
            <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-sand text-primary transition-colors group-hover:bg-primary group-hover:text-white">
              <Users className="size-6" strokeWidth={1.9} />
            </span>
            <span className="flex items-center gap-1 text-xs font-semibold text-primary group-hover:underline">
              Gérer
              <ChevronRight className="size-3.5 transition-transform group-hover:translate-x-0.5" />
            </span>
          </div>
          <div className="mt-4">
            <p className="text-caption font-semibold uppercase tracking-wide text-ink-soft">
              Équipe
            </p>
            <p className="mt-1 text-3xl font-bold tabular-nums text-ink">
              {fleet.length} <span className="text-base font-normal text-ink-soft">équipiers</span>
            </p>
            <p className="mt-1.5 text-xs font-medium text-primary">
              Voir l&apos;effectif, les statuts et la gestion de la flotte →
            </p>
          </div>
        </Link>
      </section>

      {/* Demandes de livraison */}
      <section aria-labelledby="demandes-section-title" className="animate-fade-up">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id="demandes-section-title" className="text-h3 text-ink">
              Demandes de livraison
            </h2>
            <p className="text-sm text-ink-soft">
              Répondez dans la fenêtre de 2 minutes : acceptez et attribuez un coursier, ou refusez —
              la demande part alors à la société suivante.
            </p>
          </div>
          {requests.length > 0 ? (
            <span className="rounded-full bg-primary/10 px-3 py-1 text-caption font-bold text-primary">
              {requests.length} en attente
            </span>
          ) : null}
        </div>

        {requests.length === 0 ? (
          <EmptyState
            icon={Inbox}
            title="Aucune demande de livraison en attente"
            hint="Dès qu'un client valide une commande prête à être expédiée, la proposition apparaîtra ici avec son compte à rebours et la liste de vos coursiers disponibles."
          />
        ) : (
          <DemandsList requests={requests} availableEmployees={availableEmployees} />
        )}
      </section>

      {/* Incidents & retours au marchand (FR-15, BR-12) — visibilité du
          gestionnaire ; la résolution est détenue par le support Sugu. */}
      <section aria-labelledby="incidents-section-title" className="mt-10 animate-fade-up">
        <div className="mb-4">
          <h2 id="incidents-section-title" className="text-h3 text-ink">
            Incidents &amp; retours
          </h2>
          <p className="text-sm text-ink-soft">
            Motifs signalés par vos coursiers et commandes retournées au marchand. Le paiement du
            marchand reste détenu jusqu&apos;à résolution par le support Sugu.
          </p>
        </div>

        {activeIncidents.length === 0 ? (
          <EmptyState
            icon={ShieldCheck}
            title="Aucun incident en cours"
            hint="Les signalements de vos coursiers apparaîtront ici avec leur motif, l'état du paiement et le suivi du retour éventuel."
          />
        ) : (
          <div className="grid gap-2.5">
            {activeIncidents.map((incident) => {
              const returned = incident.deliveryStatus === "returned";
              const paymentLabel =
                incident.paymentReleaseState === "held"
                  ? "Paiement détenu"
                  : incident.paymentReleaseState === "released"
                    ? "Paiement libéré"
                    : "Paiement bloqué";
              return (
                <Card key={incident.id} className="flex flex-wrap items-start justify-between gap-3 px-5 py-4">
                  <div className="flex min-w-0 flex-1 gap-3">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
                      {returned ? <Undo2 className="size-4" /> : <ShieldAlert className="size-4" />}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-ink">
                        {INCIDENT_TYPE_LABELS[incident.incidentType]} · {incident.orderRef}
                      </p>
                      <p className="text-caption text-ink-soft">
                        {incident.courierName} · {formatRelative(incident.createdAt)}
                      </p>
                      {incident.note ? (
                        <p className="mt-1 line-clamp-2 text-caption text-ink-soft">{incident.note}</p>
                      ) : null}
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1.5">
                    <Badge variant="destructive">
                      {returned ? "Retour au marchand" : "Incident ouvert"}
                    </Badge>
                    <span className="text-caption font-medium text-ink-soft">{paymentLabel}</span>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </section>
    </main>
  );
}
