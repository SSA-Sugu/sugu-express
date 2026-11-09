/**
 * lib/sugu/support/guard.ts
 * Garde d'autorisation du Support Sugu (Sugu Operations).
 *
 * Règle de sécurité (non négociable) : seul un compte dont la persona est
 * `support` (dev principal), `org` (compte plateforme historique) ou
 * `support_admin` (admin ajouté par le dev principal) atteint la console.
 * Le refus est appliqué côté SERVEUR — l'interface n'est jamais la seule
 * barrière. Ce que chaque rôle peut FAIRE est tranché par la matrice
 * (`lib/sugu/permissions.ts`), re-vérifiée par chaque action.
 *
 * Un admin désactivé (`support_members.active = false`) est refusé même si sa
 * session est encore valide.
 */
import { cache } from "react";
import { getCurrentAccount } from "@/lib/sugu/queries";
import { createServiceClient } from "@/lib/supabase/service-client";
import { isSupportOwner, isSupportRole, supportRoleLabel } from "@/lib/sugu/permissions";
import type { PersonaRole } from "@/lib/supabase/types";

export type SupportAuth =
  | {
      ok: true;
      userId: string;
      role: PersonaRole;
      /** Nom affiché et inscrit dans le journal d'audit. */
      name: string;
      roleLabel: string;
      /** Dev principal (gère sociétés, équipe, réglages, journal). */
      isOwner: boolean;
    }
  | { ok: false; reason: "unauthenticated" | "forbidden" };

/**
 * Résout le compte Support courant. Retourne un discriminant (jamais de throw) :
 * les pages traduisent `ok:false` en écran « Accès refusé » ou en redirection.
 * `cache()` (React) mémoïse la résolution par requête (layout + page).
 */
export const requireSupport = cache(async (): Promise<SupportAuth> => {
  const { userId, account } = await getCurrentAccount();

  if (!userId) return { ok: false, reason: "unauthenticated" };
  if (!account || !isSupportRole(account.role)) return { ok: false, reason: "forbidden" };

  const role = account.role;
  let name = supportRoleLabel(role);

  // Profil (nom affiché, actif/désactivé). Le dev principal n'a pas besoin de
  // ligne : l'absence de profil — ou de table avant la migration 012 — n'est
  // jamais bloquante.
  try {
    const { data, error } = await createServiceClient()
      .from("support_members")
      .select("display_name, active")
      .eq("id", userId)
      .maybeSingle();

    // Fail-closed pour les admins support : une erreur DB ou l'absence de
    // profil ne doit jamais réactiver un compte désactivé.
    if (error) {
      if (role === "support_admin") return { ok: false, reason: "forbidden" };
    } else if (data) {
      if (data.active === false) return { ok: false, reason: "forbidden" };
      if (data.display_name) name = data.display_name;
    } else if (role === "support_admin") {
      return { ok: false, reason: "forbidden" };
    }
  } catch {
    if (role === "support_admin") return { ok: false, reason: "forbidden" };
    // Profil illisible pour les rôles historiques : libellé par défaut.
  }

  return { ok: true, userId, role, name, roleLabel: supportRoleLabel(role), isOwner: isSupportOwner(role) };
});

/** Dev principal uniquement : sociétés, équipe, réglages, journal. */
export async function requireSupportOwner(): Promise<SupportAuth> {
  const auth = await requireSupport();
  if (!auth.ok) return auth;
  return auth.isOwner ? auth : { ok: false, reason: "forbidden" };
}
