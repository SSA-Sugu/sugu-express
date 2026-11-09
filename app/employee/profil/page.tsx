/**
 * app/employee/profil/page.tsx
 * Page « Profil » — identité du coursier, statistiques personnelles sobres
 * (pas de graphiques), livraisons récentes et compte (véhicule, aide,
 * déconnexion). Aucun portefeuille, aucune note, aucune ludification
 * (spécification). « Temps moyen par course » n'apparaît que si des
 * horodatages fiables existent (jamais de durée fabriquée).
 */
import {
  BadgeCheck,
  CalendarDays,
  LogOut,
  Motorbike,
  PackageCheck,
  PackageOpen,
  Phone,
  Star,
  Timer,
} from "lucide-react";
import { Avatar, Badge, Card, EmptyState, SectionHeading, StatCard } from "@/components/ui";
import AvailabilityToggle from "@/components/employee/availability-toggle";
import HelpSheet from "@/components/employee/help-sheet";
import MissionSummaryRow from "@/components/employee/mission-summary-row";
import { requireEmployee } from "@/lib/sugu/employee/guard";
import { getProfileView } from "@/lib/sugu/employee/queries";
import { getSupportWhatsappNumber } from "@/lib/sugu/support/queries";
import { signOut } from "@/lib/auth/actions";
import { vehicleLabel } from "@/lib/sugu/format";

export const dynamic = "force-dynamic";

/** Durée moyenne lisible (« 45 min », « 1 h 05 »). */
function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest > 0 ? `${hours} h ${String(rest).padStart(2, "0")}` : `${hours} h`;
}

export default async function ProfilPage() {
  const auth = await requireEmployee();
  if (!auth.ok) return null; // le layout rend déjà « Accès refusé »

  const { profile, stats, recent } = await getProfileView(auth.employeeId);
  // Numéro WhatsApp Business unique du support (ne jette jamais).
  const supportWhatsapp = await getSupportWhatsappNumber();
  // véhicule du parc : moto (Voiture supportée par le modèle mais non proposée)

  return (
    <div className="grid w-full min-w-0 gap-6 overflow-x-clip px-5 pt-6">
      <header>
        <h1 className="text-h1 text-ink">Profil</h1>
        <p className="mt-1 text-sm text-ink-soft">Votre compte et vos statistiques</p>
      </header>

      {/* Identité : nom, société, véhicule, disponibilité */}
      <Card className="grid gap-4 p-5">
        <div className="flex items-center gap-4">
          <Avatar name={profile.name} size="lg" />
          <div className="min-w-0">
            <p className="truncate text-h3 text-ink">{profile.name}</p>
            <p className="truncate text-sm text-ink-soft">{profile.companyName}</p>
          </div>
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-border pt-4">
          <Badge variant="secondary" className="gap-1.5">
            <Motorbike className="size-3.5" />
            {vehicleLabel(profile.vehicleType)}
          </Badge>
          <AvailabilityToggle available={profile.available} />
        </div>
      </Card>

      {/* Statistiques personnelles — 2×2, sans graphiques */}
      <section aria-label="Vos statistiques" className="min-w-0">
        <SectionHeading title="Vos statistiques" subtitle="Depuis vos débuts chez Sugu" />
        <div className="grid w-full min-w-0 grid-cols-2 gap-3">
          <StatCard label="Courses livrées" value={stats.deliveredTotal} icon={PackageCheck} tone="forest" />
          <StatCard
            label="Taux de réussite"
            value={stats.successRate != null ? `${stats.successRate} %` : "—"}
            hint={stats.successRate != null ? undefined : "Pas encore de course"}
            icon={BadgeCheck}
          />
          <StatCard label="Courses cette semaine" value={stats.deliveredThisWeek} icon={CalendarDays} />
          {stats.ratingAverage != null ? (
            <StatCard
              label="Note des clients"
              value={`${stats.ratingAverage.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} / 5`}
              icon={Star}
            />
          ) : null}
          {stats.avgMinutesPerRun != null ? (
            <StatCard label="Temps moyen par course" value={formatDuration(stats.avgMinutesPerRun)} icon={Timer} />
          ) : null}
        </div>
      </section>

      {/* Livraisons récentes */}
      <section aria-label="Livraisons récentes" className="min-w-0">
        <SectionHeading title="Livraisons récentes" subtitle="Vos dernières courses" />
        {recent.length === 0 ? (
          <EmptyState
            icon={PackageOpen}
            title="Aucune livraison pour le moment"
            hint="Vos courses terminées apparaîtront ici."
          />
        ) : (
          <div className="grid w-full min-w-0 grid-cols-1 gap-2.5">
            {recent.map((mission) => (
              <MissionSummaryRow key={mission.id} mission={mission} />
            ))}
          </div>
        )}
      </section>

      {/* Compte : véhicule, contact, aide, déconnexion */}
      <section aria-label="Compte">
        <SectionHeading title="Compte" subtitle="Votre véhicule et vos accès" />
        <Card className="divide-y divide-border">
          <p className="flex items-center justify-between px-5 py-3.5 text-sm">
            <span className="flex items-center gap-2 text-ink-soft">
              <Motorbike className="size-4" />
              Véhicule
            </span>
            <span className="font-semibold text-ink">{vehicleLabel(profile.vehicleType)}</span>
          </p>
          <p className="flex items-center justify-between px-5 py-3.5 text-sm">
            <span className="flex items-center gap-2 text-ink-soft">
              <Phone className="size-4" />
              Téléphone
            </span>
            <span className="font-semibold text-ink">{profile.phone ?? "—"}</span>
          </p>
        </Card>
        <div className="mt-3 grid gap-2.5">
          <HelpSheet companyName={profile.companyName} supportWhatsapp={supportWhatsapp} />
          <form action={signOut}>
            <button
              type="submit"
              className="flex min-h-12 w-full items-center gap-3 rounded-2xl border border-border bg-surface px-4 text-left shadow-card transition-all hover:shadow-lift active:scale-[0.99]"
            >
              <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
                <LogOut className="size-4" />
              </span>
              <span className="flex-1 text-sm font-semibold text-destructive">Se déconnecter</span>
            </button>
          </form>
        </div>
      </section>
    </div>
  );
}
