/**
 * lib/sugu/support/audit.ts
 * Journal d'audit du Support (`app_sugu.support_audit_log`).
 *
 * PRD « Abuse/fraud controls » : toute action privilégiée du Support enregistre
 * l'acteur, l'objet visé, le motif et l'horodatage. Pour un litige, le journal
 * est aussi la chronologie du dossier (prise en charge, notes, décision).
 *
 * L'écriture suit l'effet métier (un paiement libéré ne peut pas être « rollbacké ») :
 * en cas d'échec d'écriture du journal, l'erreur est tracée côté serveur et l'action
 * n'est pas annulée — la ligne métier (resolved_by / resolution_note…) reste la
 * source d'audit de dernier recours.
 */
import type { createServiceClient } from "@/lib/supabase/service-client";
import type { AuditTarget, Json } from "@/lib/supabase/types";

type Admin = ReturnType<typeof createServiceClient>;

export interface AuditActor {
  userId: string;
  name: string;
  role: string;
}

export interface AuditEntryInput {
  action: string;
  targetType: AuditTarget;
  targetId?: string | null;
  summary: string;
  details?: Json;
}

export async function logAudit(admin: Admin, actor: AuditActor, entry: AuditEntryInput): Promise<void> {
  try {
    const { error } = await admin.from("support_audit_log").insert({
      actor_id: actor.userId,
      actor_name: actor.name,
      actor_role: actor.role,
      action: entry.action,
      target_type: entry.targetType,
      target_id: entry.targetId ?? null,
      summary: entry.summary.slice(0, 500),
      details: entry.details ?? {},
    });
    if (error) console.error("[support-audit] écriture impossible :", error.message);
  } catch (e) {
    console.error("[support-audit] écriture impossible :", e);
  }
}

/** Libellés des actions du journal (affichage). */
export const AUDIT_ACTION_LABELS: Record<string, string> = {
  "company.create": "Société créée",
  "company.approve": "Société approuvée",
  "company.suspend": "Société suspendue",
  "company.pending": "Société remise en attente",
  "company.update": "Société modifiée",
  "company.reset_password": "Mot de passe gestionnaire réinitialisé",
  "company.delete": "Société supprimée",
  "company.archive": "Société archivée",
  "company.restore": "Société restaurée",
  "team.add_admin": "Admin support ajouté",
  "team.deactivate": "Admin support désactivé",
  "team.reactivate": "Admin support réactivé",
  "team.remove_admin": "Admin support supprimé",
  "team.reset_password": "Mot de passe admin réinitialisé",
  "settings.whatsapp": "Numéro WhatsApp du support modifié",
  "dispute.claim": "Litige pris en charge",
  "dispute.unclaim": "Litige remis en file",
  "dispute.note": "Note interne",
  "dispute.resolve": "Litige résolu",
  "dispute.payment_release": "Paiement libéré",
  "dispute.payment_block": "Paiement bloqué",
  "dispute.return_confirmed": "Retour marchand confirmé",
};
