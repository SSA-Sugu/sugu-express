/**
 * lib/sugu/permissions.ts
 * Matrice de permissions — source de vérité unique (PRD « Permission matrix »).
 *
 * Chaque capacité métier est mappée aux personas autorisées. Les gardes
 * (`requireCompanyManager`, `requireEmployee`, `requireSupport`) et les actions
 * serveur CONSULTENT cette matrice : l'autorisation est toujours appliquée côté
 * serveur, jamais masquée par CSS (PRD « Security/compliance constraints »).
 *
 * Personas PRD → personas app_sugu :
 *   · Sugu Support   → `support` (et `org`, compte plateforme historique)
 *   · Company manager→ `company`
 *   · Courier        → `employee`
 *   · Merchant/client→ `merchant` (agit dans Sugu, pas dans Sugu Express)
 */
import type { PersonaRole } from "@/lib/supabase/types";

/** Capacités de la matrice de permissions PRD. */
export type Capability =
  | "verify_suspend_company"
  | "configure_company"
  | "receive_offer"
  | "accept_refuse_request"
  | "assign_reassign_before_pickup"
  | "confirm_pickup_submit_otp"
  | "report_incident"
  | "resolve_incident"
  | "view_reconciliation"
  | "message_order_scoped"
  | "confirm_return";

/** Rôles app_sugu (le Support regroupe `support` et `org`). */
type MatrixRole = Extract<PersonaRole, "company" | "employee" | "merchant" | "support" | "org">;

const MATRIX: Record<Capability, ReadonlySet<MatrixRole>> = {
  verify_suspend_company: new Set(["support", "org"]),
  configure_company: new Set(["company"]),
  receive_offer: new Set(["company", "support", "org"]),
  accept_refuse_request: new Set(["company"]),
  assign_reassign_before_pickup: new Set(["company"]),
  confirm_pickup_submit_otp: new Set(["employee"]),
  report_incident: new Set(["employee"]),
  resolve_incident: new Set(["support", "org"]),
  view_reconciliation: new Set(["company", "support", "org"]),
  message_order_scoped: new Set(["company", "employee", "merchant", "support", "org"]),
  confirm_return: new Set(["merchant", "support", "org"]),
};

/** Le rôle Support regroupe `support` et le compte plateforme `org`. */
export function isSupportRole(role: PersonaRole | null | undefined): boolean {
  return role === "support" || role === "org";
}

/**
 * Vérifie qu'un rôle possède une capacité (matrice PRD). Utilisé par les
 * actions serveur avant toute écriture sensible.
 */
export function can(role: PersonaRole | null | undefined, capability: Capability): boolean {
  if (!role) return false;
  return MATRIX[capability].has(role as MatrixRole);
}

/**
 * Raccourci : lève une erreur d'autorisation si le rôle n'a pas la capacité.
 * À utiliser dans les actions serveur pour un refus explicite et auditable.
 */
export function assertCan(role: PersonaRole | null | undefined, capability: Capability): void {
  if (!can(role, capability)) {
    throw new Error(`forbidden:${capability}`);
  }
}
