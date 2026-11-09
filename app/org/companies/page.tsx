import CompaniesManager from "@/components/support/companies-manager";
import OwnerOnlyNotice from "@/components/support/owner-only-notice";
import { requireSupportOwner } from "@/lib/sugu/support/guard";
import { getCompaniesForSupport } from "@/lib/sugu/support/queries";

export const metadata = { title: "Sociétés — Support Sugu" };

/**
 * app/org/companies/page.tsx
 * Sociétés de livraison partenaires — DEV PRINCIPAL uniquement. Il n'y a pas
 * d'inscription : c'est ici qu'une société est créée, approuvée, suspendue,
 * modifiée, supprimée (ou archivée si elle a un historique).
 */
export default async function CompaniesPage() {
  const auth = await requireSupportOwner();
  if (!auth.ok) return <OwnerOnlyNotice what="La gestion des sociétés partenaires" />;

  const companies = await getCompaniesForSupport();

  return (
    <main className="mx-auto w-full max-w-[1280px] px-4 py-8 sm:px-8">
      <header className="mb-8 animate-fade-up">
        <p className="text-caption font-semibold uppercase tracking-wide text-primary">Sugu Operations</p>
        <h1 className="mt-1 text-h1 text-ink">Sociétés partenaires</h1>
        <p className="mt-1 text-sm text-ink-soft">
          Sugu Express est une application interne : aucune société ne s&apos;inscrit seule. Vous créez la société et
          le compte de son gestionnaire, puis vous l&apos;approuvez ; approuver la rend éligible aux offres, la
          suspendre l&apos;en retire immédiatement.
        </p>
      </header>
      <CompaniesManager companies={companies} />
    </main>
  );
}
