import Link from "next/link";
import { AlertTriangle, ArrowRight, CheckCircle2, Hand, Inbox, UserRoundCheck } from "lucide-react";
import { StatCard } from "@/components/ui";
import DisputesBoard from "@/components/support/disputes-board";
import { requireSupport } from "@/lib/sugu/support/guard";
import { can } from "@/lib/sugu/permissions";
import { sweepExpiredOffersGlobal, sweepPendingDispatch } from "@/lib/sugu/dispatch";
import { countResolvedLastDays, getCompaniesForSupport, getSupportQueue } from "@/lib/sugu/support/queries";

export const metadata = { title: "Litiges — Support Sugu" };

/**
 * app/org/page.tsx
 * Console des litiges du Support Sugu — dev principal ET admins support :
 *   1. file des litiges à traiter (prise en charge, contact WhatsApp, notes,
 *      résolution avec motif) ;
 *   2. historique complet des litiges résolus (qui, quand, pourquoi).
 * La gestion des sociétés, de l'équipe et le journal sont des pages à part,
 * réservées au dev principal.
 */
export default async function SupportPage() {
  const auth = await requireSupport();
  if (!auth.ok) return null; // le layout rend déjà « Accès refusé »

  // Le Support est la surface de dernier recours : c'est aussi lui qui fait
  // avancer la file de dispatch quand aucune société n'est connectée
  // (admission des commandes payées + expiration des offres — BR-05).
  await sweepPendingDispatch();
  await sweepExpiredOffersGlobal();

  const [queue, companies] = await Promise.all([
    getSupportQueue(),
    // Le dev principal voit aussi les sociétés à approuver ; l'admin n'en a pas besoin.
    auth.isOwner ? getCompaniesForSupport() : Promise.resolve([]),
  ]);

  const toDecide = queue.open.filter((i) => i.awaitingOtpDecision || i.awaitingMerchantConfirm).length;
  const unclaimed = queue.open.filter((i) => !i.claimedById).length;
  const mine = queue.open.filter((i) => i.claimedById === auth.userId).length;
  const resolvedWeek = countResolvedLastDays(queue.resolved, 7);
  const pendingCompanies = companies.filter((c) => c.status === "pending" && !c.archivedAt).length;

  return (
    <main className="mx-auto w-full max-w-[1280px] px-4 py-8 sm:px-8">
      <header className="mb-8 animate-fade-up">
        <p className="text-caption font-semibold uppercase tracking-wide text-primary">Sugu Operations</p>
        <h1 className="mt-1 text-h1 text-ink">Litiges</h1>
        <p className="mt-1 text-sm text-ink-soft">
          Chaque litige a un responsable, une chronologie et une décision motivée : le paiement d&apos;un marchand ne
          peut pas être libéré sans trace.
        </p>
      </header>

      {auth.isOwner && pendingCompanies > 0 ? (
        <Link
          href="/org/companies"
          className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface px-5 py-3.5 text-sm font-semibold text-ink shadow-card transition-all hover:shadow-lift"
        >
          <span>
            {pendingCompanies} société{pendingCompanies > 1 ? "s" : ""} en attente d&apos;approbation
          </span>
          <span className="flex items-center gap-1.5 text-primary">
            Gérer les sociétés <ArrowRight className="size-4" />
          </span>
        </Link>
      ) : null}

      <section aria-label="Indicateurs" className="mb-8 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatCard label="À traiter" value={queue.open.length} icon={Inbox} tone={queue.open.length > 0 ? "forest" : "neutral"} />
        <StatCard label="À décider" value={toDecide} icon={AlertTriangle} hint="OTP épuisé, retour marchand" />
        <StatCard label="Non pris en charge" value={unclaimed} icon={Hand} />
        <StatCard label="Mes dossiers" value={mine} icon={UserRoundCheck} />
        <StatCard label="Résolus (7 j)" value={resolvedWeek} icon={CheckCircle2} tone="success" />
      </section>

      <DisputesBoard
        open={queue.open}
        resolved={queue.resolved}
        currentUserId={auth.userId}
        isOwner={auth.isOwner}
        canReleasePayment={can(auth.role, "release_block_payment")}
      />
    </main>
  );
}
