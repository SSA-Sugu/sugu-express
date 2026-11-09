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
 *   · Dev principal  → `support` (et `org`, compte plateforme historique)
 *   · Admin support  → `support_admin` (ajouté par le dev principal, migration 012)
 *   · Company manager→ `company`
 *   · Courier        → `employee`
 *   · Merchant/client→ `merchant` (agit dans Sugu, pas dans Sugu Express)
 *
 * Règle de l'espace Support (Sugu Express est une app interne, sans inscription) :
 *   · seul le dev principal crée / approuve / suspend / supprime une société
 *     (`manage_companies`, `verify_suspend_company`) et gère l'équipe support
 *     (`manage_support_team`, `manage_support_settings`, `view_audit_log`) ;
 *   · les admins support voient et traitent les litiges, et consultent leur
 *     historique (`view_disputes`, `resolve_incident`, `confirm_return`).
 *     Pour leur retirer la libération/blocage de paiement, retirez
 *     `support_admin` de `release_block_payment` (une seule ligne).
 */
import type { PersonaRole } from "@/lib/supabase/types";

/** Capacités de la matrice de permissions PRD. */
export type Capability =
  | "verify_suspend_company"
  | "manage_companies"
  | "manage_support_team"
  | "manage_support_settings"
  | "view_audit_log"
  | "configure_company"
  | "receive_offer"
  | "accept_refuse_request"
  | "assign_reassign_before_pickup"
  | "confirm_pickup_submit_otp"
  | "report_incident"
  | "view_disputes"
  | "resolve_incident"
  | "release_block_payment"
  | "view_reconciliation"
  | "message_order_scoped"
  | "confirm_return";

/** Rôles app_sugu présents dans la matrice. */
type MatrixRole = Extract<
  PersonaRole,
  "company" | "employee" | "merchant" | "support" | "org" | "support_admin"
>;

const MATRIX: Record<Capability, ReadonlySet<MatrixRole>> = {
  /* Dev principal uniquement */
  verify_suspend_company: new Set(["support", "org"]),
  manage_companies: new Set(["support", "org"]),
  manage_support_team: new Set(["support", "org"]),
  manage_support_settings: new Set(["support", "org"]),
  view_audit_log: new Set(["support", "org"]),

  /* Société / coursier */
  configure_company: new Set(["company"]),
  receive_offer: new Set(["company", "support", "org"]),
  accept_refuse_request: new Set(["company"]),
  assign_reassign_before_pickup: new Set(["company"]),
  confirm_pickup_submit_otp: new Set(["employee"]),
  report_incident: new Set(["employee"]),

  /* Litiges : dev principal + admins support */
  view_disputes: new Set(["support", "org", "support_admin"]),
  resolve_incident: new Set(["support", "org", "support_admin"]),
  release_block_payment: new Set(["support", "org", "support_admin"]),
  confirm_return: new Set(["merchant", "support", "org", "support_admin"]),

  view_reconciliation: new Set(["company", "support", "org"]),
  message_order_scoped: new Set(["company", "employee", "merchant", "support", "org", "support_admin"]),
};

/**
 * Le rôle Support regroupe le dev principal (`support`, et le compte plateforme
 * historique `org`) ET les admins support (`support_admin`) : tous atteignent
 * la console `/org`. Ce que chacun peut y FAIRE dépend de la matrice ci-dessus.
 */
export function isSupportRole(role: PersonaRole | null | undefined): boolean {
  return role === "support" || role === "org" || role === "support_admin";
}

/** Dev principal uniquement (hors admins support). */
export function isSupportOwner(role: PersonaRole | null | undefined): boolean {
  return role === "support" || role === "org";
}

/** Libellé d'affichage du rôle Support. */
export function supportRoleLabel(role: PersonaRole | null | undefined): string {
  if (role === "support_admin") return "Admin support";
  if (role === "support" || role === "org") return "Dev principal";
  return "Support";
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
