/**
 * app/employee/messages/page.tsx
 * Page « Messages » — fils de discussion du coursier avec les MARCHANDS de SES
 * missions (jamais ceux d'un autre coursier : le loader est borné par
 * `employee_id`). Unique interlocuteur dans l'app (migration 007) : le
 * destinataire se contacte par téléphone. Tri : fils de la mission active
 * d'abord.
 */
import MessagesView from "@/components/employee/messages-view";
import { requireEmployee } from "@/lib/sugu/employee/guard";
import { getConversationsView } from "@/lib/sugu/employee/queries";

export const dynamic = "force-dynamic";

export default async function MessagesPage() {
  const auth = await requireEmployee();
  if (!auth.ok) return null; // le layout rend déjà « Accès refusé »

  const conversations = await getConversationsView(auth.employeeId);

  return (
    <div className="grid w-full min-w-0 gap-5 overflow-x-clip px-5 pt-6">
      <header>
        <h1 className="text-h1 text-ink">Messages</h1>
        <p className="mt-1 text-sm text-ink-soft">Marchands de vos missions</p>
      </header>
      <MessagesView conversations={conversations} />
    </div>
  );
}
