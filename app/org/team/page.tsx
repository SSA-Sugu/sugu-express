import OwnerOnlyNotice from "@/components/support/owner-only-notice";
import TeamManager from "@/components/support/team-manager";
import { requireSupportOwner } from "@/lib/sugu/support/guard";
import { getSupportSettings, getSupportTeam } from "@/lib/sugu/support/queries";

export const metadata = { title: "Équipe — Support Sugu" };

/**
 * app/org/team/page.tsx
 * Équipe du support et numéro WhatsApp Business — DEV PRINCIPAL uniquement.
 */
export default async function TeamPage() {
  const auth = await requireSupportOwner();
  if (!auth.ok) return <OwnerOnlyNotice what="La gestion de l'équipe support" />;

  const [members, settings] = await Promise.all([getSupportTeam(), getSupportSettings()]);

  return (
    <main className="mx-auto w-full max-w-[1280px] px-4 py-8 sm:px-8">
      <header className="mb-8 animate-fade-up">
        <p className="text-caption font-semibold uppercase tracking-wide text-primary">Sugu Operations</p>
        <h1 className="mt-1 text-h1 text-ink">Équipe &amp; WhatsApp</h1>
        <p className="mt-1 text-sm text-ink-soft">
          Ajoutez des admins pour vous aider sur les litiges et configurez le numéro WhatsApp Business du support.
        </p>
      </header>
      <TeamManager members={members} currentUserId={auth.userId} whatsappNumber={settings.whatsappNumber} />
    </main>
  );
}
