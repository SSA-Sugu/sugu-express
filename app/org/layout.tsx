import type { ReactNode } from "react";
import Link from "next/link";
import { SuguMark } from "@/components/brand/logo";
import { AuthDenied, PersonaBar } from "@/components/ui";
import SupportNav from "@/components/support/support-nav";
import { requireSupport } from "@/lib/sugu/support/guard";

/**
 * app/org/layout.tsx
 * Coquille de la console Support Sugu (espace « dev ») : barre horizontale vert
 * forêt (logo, navigation, identité + rôle + déconnexion), contenu sur fond
 * ivoire. Deux rôles y accèdent :
 *   · dev principal  → litiges, sociétés, équipe, journal ;
 *   · admin support  → litiges et historique uniquement.
 *
 * Le garde d'autorisation est appliqué ICI (défense en profondeur) : toute
 * route /org/* rend « Accès refusé » si le compte n'est pas Support. Chaque
 * page et chaque action re-vérifient le rôle côté serveur (matrice de
 * permissions) ; masquer un onglet n'est jamais la barrière.
 */
export const metadata = { title: "Support Sugu" };
export const dynamic = "force-dynamic";

export default async function SupportLayout({ children }: { children: ReactNode }) {
  const auth = await requireSupport();
  if (!auth.ok) {
    return (
      <AuthDenied
        title="Support Sugu — Sugu Express"
        hint="Cette console est réservée aux comptes Support de Sugu Operations. Les gestionnaires utilisent /company et les coursiers /employee."
      />
    );
  }

  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <header className="sticky top-0 z-20 border-b border-white/10 bg-forest">
        <div className="mx-auto flex h-16 w-full max-w-[1280px] items-center justify-between gap-3 px-4 sm:px-8">
          <div className="flex items-center gap-4 sm:gap-6">
            <Link href="/org" className="flex shrink-0 items-center gap-2 active:scale-95">
              <SuguMark size={26} />
              <span className="hidden text-sm font-bold tracking-tight text-white sm:inline">
                Sugu <span className="font-semibold text-leaf-bright">Support</span>
              </span>
            </Link>
            <SupportNav isOwner={auth.isOwner} />
          </div>
          <PersonaBar name={auth.name} roleLabel={auth.roleLabel} />
        </div>
      </header>
      <div className="flex-1">{children}</div>
    </div>
  );
}
