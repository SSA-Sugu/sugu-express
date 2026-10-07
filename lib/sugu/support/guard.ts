/**
 * lib/sugu/support/guard.ts
 * Garde d'autorisation du Support Sugu (Sugu Operations).
 *
 * Règle de sécurité (non négociable) : seul un compte dont la persona est
 * `support` (ou le compte plateforme historique `org`) atteint la file
 * d'incidents. Le refus est appliqué côté SERVEUR — l'interface n'est jamais
 * la seule barrière. La capacité `resolve_incident` de la matrice de
 * permissions (`lib/sugu/permissions.ts`) est re-vérifiée par les actions.
 */
import { cache } from "react";
import { getCurrentAccount } from "@/lib/sugu/queries";
import { isSupportRole } from "@/lib/sugu/permissions";
import type { PersonaRole } from "@/lib/supabase/types";

export type SupportAuth =
  | { ok: true; userId: string; role: PersonaRole }
  | { ok: false; reason: "unauthenticated" | "forbidden" };

/**
 * Résout le compte Support courant. Retourne un discriminant (jamais de throw) :
 * les pages traduisent `ok:false` en écran « Accès refusé » ou en redirection.
 * `cache()` (React) mémoïse la résolution par requête (layout + page).
 */
export const requireSupport = cache(async (): Promise<SupportAuth> => {
  const { userId, account } = await getCurrentAccount();

  if (!userId) return { ok: false, reason: "unauthenticated" };
  if (!isSupportRole(account?.role)) return { ok: false, reason: "forbidden" };

  return { ok: true, userId, role: account!.role };
});
