import type { ReactNode } from "react";
import Link from "next/link";
import { SuguMark } from "@/components/brand/logo";
import { AuthDenied, PersonaBar } from "@/components/ui";
import CompanyNav from "@/components/company/company-nav";
import { requireCompanyManager } from "@/lib/sugu/manager/guard";
import ContactSupportLink from "@/components/support/contact-support-link";
import { getManagerCompany } from "@/lib/sugu/manager/queries";
import { getSupportWhatsappNumber } from "@/lib/sugu/support/queries";

/**
 * app/company/layout.tsx
 * Coquille de l'espace gestionnaire : barre horizontale verte (logo Sugu
 * Express à gauche, navigation 5 sections, identité + déconnexion à droite),
 * puis le contenu sur fond ivoire chaud.
 *
 * Le garde d'autorisation est appliqué ICI (défense en profondeur) : toute
 * route /company/* rend « Accès refusé » si le compte n'est pas un
 * gestionnaire de société. Les pages re-vérifient via le même garde (mémoïsé
 * par requête) pour borner leurs lectures à `companyId`.
 */
export default async function CompanyLayout({ children }: { children: ReactNode }) {
  const auth = await requireCompanyManager();
  if (!auth.ok) {
    return <AuthDenied title="Espace gestionnaire — Sugu Express" />;
  }

  const [company, supportWhatsapp] = await Promise.all([
    getManagerCompany(auth.companyId),
    getSupportWhatsappNumber(),
  ]);

  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <header className="sticky top-0 z-20 border-b border-white/10 bg-forest">
        <div className="mx-auto flex h-16 w-full max-w-[1280px] items-center justify-between gap-3 px-4 sm:px-8">
          <div className="flex min-w-0 flex-1 items-center gap-4 sm:gap-6">
            <Link href="/company" className="flex shrink-0 items-center gap-2 active:scale-95">
              <SuguMark size={26} />
              <span className="hidden text-sm font-bold tracking-tight text-white sm:inline">
                Sugu <span className="font-semibold text-leaf-bright">Express</span>
              </span>
            </Link>
            <CompanyNav />
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <ContactSupportLink phone={supportWhatsapp} context={`gestionnaire de ${company.name}.`} />
            <PersonaBar name={company.name} roleLabel="Gestionnaire" />
          </div>
        </div>
      </header>
      <div className="flex-1">{children}</div>
    </div>
  );
}
