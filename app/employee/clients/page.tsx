/**
 * app/employee/clients/page.tsx
 * Page « Clients » — carnet des destinataires liés aux livraisons du coursier.
 *
 * Ce n'est PAS l'annuaire de la plateforme : uniquement les clients que ce
 * coursier a livrés ou doit livrer. La confidentialité est appliquée côté
 * serveur (queries.ts) : le téléphone n'existe dans les données que pour une
 * mission encore attribuée ; l'UI n'a donc rien à masquer.
 */
import ClientsView from "@/components/employee/clients-view";
import { requireEmployee } from "@/lib/sugu/employee/guard";
import { getClientsView } from "@/lib/sugu/employee/queries";

export const dynamic = "force-dynamic";

export default async function ClientsPage() {
  const auth = await requireEmployee();
  if (!auth.ok) return null; // le layout rend déjà « Accès refusé »

  const clients = await getClientsView(auth.employeeId);

  return (
    <div className="grid w-full min-w-0 gap-5 overflow-x-clip px-5 pt-6">
      <header>
        <h1 className="text-h1 text-ink">Clients</h1>
        <p className="mt-1 text-sm text-ink-soft">Vos clients liés à vos livraisons</p>
      </header>
      <ClientsView clients={clients} />
    </div>
  );
}
