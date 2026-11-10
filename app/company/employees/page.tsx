import { AuthDenied } from "@/components/ui";
import RosterManager from "@/components/company/roster-manager";
import { requireCompanyManager } from "@/lib/sugu/manager/guard";
import { getFleet } from "@/lib/sugu/manager/queries";

export const metadata = { title: "Équipe" };

export default async function TeamPage() {
  const auth = await requireCompanyManager();
  if (!auth.ok) return <AuthDenied title="Équipe de livraison" />;

  const fleet = await getFleet(auth.companyId);

  return (
    <main className="mx-auto w-full max-w-[1280px] px-4 py-8 sm:px-8">
      <header className="mb-8 animate-fade-up">
        <p className="text-caption font-semibold uppercase tracking-wide text-primary">
          Gestion de flotte
        </p>
        <h1 className="mt-1 text-h1 text-ink">Équipe &amp; Équipiers</h1>
        <p className="mt-1 text-sm text-ink-soft">
          Supervisez la disponibilité de vos coursiers, activez ou désactivez leur statut,
          supprimez un membre sans historique et ajoutez de nouveaux membres à la flotte.
        </p>
      </header>

      <RosterManager initialFleet={fleet} />
    </main>
  );
}
