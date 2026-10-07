/**
 * app/employee/page.tsx
 * Page « Missions » — destination par défaut de la PWA livreur.
 *
 * Objectif (spécification) : le coursier comprend sa situation en moins de
 * trois secondes — mission active ? prochaine action ? où aller ? quel bouton
 * confirme l'étape ? Sans mission, un état vide calme et honnête (jamais de
 * fausse course), le contrôle de disponibilité restant visible.
 */
import { PackageOpen } from "lucide-react";
import { EmptyState, SectionHeading } from "@/components/ui";
import AvailabilityToggle from "@/components/employee/availability-toggle";
import RoutePreview from "@/components/employee/mission/route-preview";
import MissionCard from "@/components/employee/mission/mission-card";
import MissionSummaryRow from "@/components/employee/mission-summary-row";
import { requireEmployee } from "@/lib/sugu/employee/guard";
import { getEmployeeIdentity, getMissionsView } from "@/lib/sugu/employee/queries";
import { MISSION_STEP_LABELS } from "@/lib/sugu/employee/types";
import { cn } from "@/lib/utils";

export default async function MissionsPage() {
  const auth = await requireEmployee();
  if (!auth.ok) return null; // le layout rend déjà « Accès refusé »

  const [identity, view] = await Promise.all([
    getEmployeeIdentity(auth.employeeId),
    getMissionsView(auth.employeeId),
  ]);
  const { active, upcoming, recent } = view;

  return (
    <div className="grid w-full min-w-0 gap-6 overflow-x-clip px-5 pt-6">
      {/* En-tête : salutation, disponibilité, situation courante */}
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-h1 text-ink">Bonjour {identity.firstName}</h1>
          <p className="mt-1 flex items-center gap-1.5 text-sm text-ink-soft">
            <span
              aria-hidden
              className={cn(
                "size-2 shrink-0 rounded-full",
                active ? "animate-pulse-soft bg-leaf" : "bg-sand-strong"
              )}
            />
            {active ? MISSION_STEP_LABELS[active.step] : "Aucune mission active"}
          </p>
        </div>
        <AvailabilityToggle available={identity.available} />
      </header>

      {/* Mission active : itinéraire puis carte opérationnelle */}
      {active ? (
        <section aria-label="Mission active" className="stagger grid w-full min-w-0 grid-cols-1 gap-4">
          <RoutePreview mission={active} />
          <MissionCard mission={active} />
        </section>
      ) : (
        <EmptyState
          icon={PackageOpen}
          title="Aucune mission pour le moment"
          hint="Une nouvelle course apparaîtra automatiquement ici dès que votre société vous l'attribuera. Restez disponible pour être sollicité."
        />
      )}

      {/* File d'attente : prochaines missions déjà attribuées */}
      {upcoming.length > 0 ? (
        <section aria-label="Missions à suivre" className="min-w-0">
          <SectionHeading title="À suivre" subtitle="Attribuées, pas encore démarrées" />
          <div className="grid w-full min-w-0 grid-cols-1 gap-2.5">
            {upcoming.map((mission) => (
              <MissionSummaryRow
                key={mission.id}
                mission={{
                  id: mission.id,
                  orderRef: mission.orderRef,
                  merchantName: mission.merchantName,
                  recipientFirstName: mission.recipientFirstName,
                  status: mission.status,
                  step: mission.step,
                  fee: mission.fee,
                  at: mission.assignedAt,
                }}
              />
            ))}
          </div>
        </section>
      ) : null}

      {/* Historique léger (pas un onglet — spécification) */}
      {recent.length > 0 ? (
        <section aria-label="Missions récentes" className="min-w-0">
          <SectionHeading title="Missions récentes" subtitle="Vos dernières courses" />
          <div className="grid w-full min-w-0 grid-cols-1 gap-2.5">
            {recent.map((mission) => (
              <MissionSummaryRow key={mission.id} mission={mission} />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
