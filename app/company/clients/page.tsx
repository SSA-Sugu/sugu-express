import { AuthDenied } from "@/components/ui";
import ClientsView from "@/components/company/clients-view";
import { requireCompanyManager } from "@/lib/sugu/manager/guard";
import { getManagerClients } from "@/lib/sugu/manager/queries";

export const metadata = { title: "Clients" };

export default async function CompanyClientsPage() {
  const auth = await requireCompanyManager();
  if (!auth.ok) return <AuthDenied title="Clients" />;

  const clients = await getManagerClients(auth.companyId);

  return (
    <main className="mx-auto w-full max-w-[1280px] px-4 py-8 sm:px-8">
      <header className="mb-8 animate-fade-up">
        <h1 className="text-h1 text-ink">Clients</h1>
        <p className="mt-1 text-sm text-ink-soft">
          Les commerçants pour lesquels vous effectuez des livraisons : volume de courses, dernière
          livraison et son état.
        </p>
      </header>

      <ClientsView clients={clients} />
    </main>
  );
}
