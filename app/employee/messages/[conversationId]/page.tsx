/**
 * app/employee/messages/[conversationId]/page.tsx
 * Fil de conversation détaillé — écran de soutien de l'onglet Messages.
 *
 * Sécurité : `getThreadView` re-vérifie côté serveur que la conversation
 * appartient au coursier connecté (`.eq("employee_id", …)`) et renvoie
 * `null` sinon — traduit ici en 404, jamais en fuite inter-coursiers.
 */
import { notFound } from "next/navigation";
import ThreadView from "@/components/employee/thread-view";
import { requireEmployee } from "@/lib/sugu/employee/guard";
import { getThreadView } from "@/lib/sugu/employee/queries";

export const dynamic = "force-dynamic";

export default async function ConversationPage({
  params,
}: {
  params: Promise<{ conversationId: string }>;
}) {
  const auth = await requireEmployee();
  if (!auth.ok) return null; // le layout rend déjà « Accès refusé »

  const { conversationId } = await params;
  const thread = await getThreadView(conversationId, auth.employeeId);
  if (!thread) notFound();

  return <ThreadView thread={thread} />;
}
