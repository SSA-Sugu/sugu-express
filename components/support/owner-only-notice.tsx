/**
 * components/support/owner-only-notice.tsx
 * Écran affiché à un admin support qui atteint une page réservée au dev
 * principal (sociétés, équipe, journal). Le refus réel est appliqué côté
 * serveur par `requireSupportOwner()` ; ceci n'est que l'écran d'explication.
 */
import Link from "next/link";
import { Lock } from "lucide-react";
import { EmptyState } from "@/components/ui";

export default function OwnerOnlyNotice({ what }: { what: string }) {
  return (
    <main className="mx-auto w-full max-w-[720px] px-4 py-16 sm:px-8">
      <EmptyState
        icon={Lock}
        title="Réservé au dev principal"
        hint={`${what} est réservé au dev principal. En tant qu'admin support, vous traitez les litiges et consultez leur historique.`}
        action={
          <Link
            href="/org"
            className="inline-flex h-9 items-center justify-center gap-2 rounded-full border border-border bg-surface px-4 text-sm font-semibold text-ink transition-all hover:bg-sand active:scale-[0.97]"
          >
            Retour aux litiges
          </Link>
        }
      />
    </main>
  );
}
