/**
 * lib/auth/identifier.ts
 * Résolution de l'identifiant de connexion — SERVEUR UNIQUEMENT.
 *
 * Les coursiers se connectent le plus souvent avec leur téléphone, pas avec un
 * email. Supabase Auth ne connaît que l'email du compte (réel, ou adresse
 * interne sur le domaine produit quand aucun email n'a été fourni) : on
 * retrouve donc l'email à partir du numéro saisi, en comparant les numéros
 * normalisés des fiches coursier de `app_sugu.delivery_employees`.
 *
 * Aucune donnée sensible n'est renvoyée : uniquement l'email technique utilisé
 * pour `signInWithPassword`.
 */
import { createServiceClient } from "@/lib/supabase/service-client";
import { getAuthEmail } from "@/lib/sugu/support/accounts";
import { normalizePhone } from "@/lib/sugu/support/whatsapp";

export function looksLikeEmail(identifier: string): boolean {
  return identifier.includes("@");
}

type EmployeeRow = {
  id: string;
  employee?: { id: string; name: string; contact: string | null } | { id: string; name: string; contact: string | null }[] | null;
};

function firstEmployee(value: EmployeeRow["employee"]) {
  return Array.isArray(value) ? (value[0] ?? null) : (value ?? null);
}

export type ResolvedIdentifier =
  | { ok: true; email: string }
  | { ok: false; error: string };

/**
 * Trouve le compte coursier dont le téléphone correspond au numéro saisi.
 * Un numéro partagé par plusieurs comptes est refusé (connexion ambiguë).
 */
export async function resolveEmployeeEmailByPhone(raw: string): Promise<ResolvedIdentifier> {
  const digits = normalizePhone(raw);
  if (!digits) {
    return { ok: false, error: "Numéro de téléphone invalide (ex. 70 12 34 56)." };
  }

  const admin = createServiceClient();
  const { data, error } = await admin
    .from("accounts")
    .select("id, employee:delivery_employees(id, name, contact)")
    .eq("role", "employee");
  if (error) {
    return { ok: false, error: "Service d'authentification injoignable. Réessayez." };
  }

  const matches = ((data ?? []) as unknown as EmployeeRow[]).filter((row) => {
    const employee = firstEmployee(row.employee);
    return Boolean(employee) && normalizePhone(employee?.contact) === digits;
  });

  if (matches.length === 0) {
    return { ok: false, error: "Aucun compte coursier ne correspond à ce numéro." };
  }
  if (matches.length > 1) {
    return {
      ok: false,
      error: "Ce numéro est associé à plusieurs comptes. Connectez-vous avec votre adresse email.",
    };
  }

  const email = await getAuthEmail(admin, matches[0].id);
  if (!email) {
    return { ok: false, error: "Compte de connexion introuvable. Contactez le support." };
  }
  return { ok: true, email };
}

/** Email technique à utiliser dans `signInWithPassword` pour cet identifiant. */
export async function resolveSignInEmail(identifier: string): Promise<ResolvedIdentifier> {
  const value = identifier.trim();
  if (!value) return { ok: false, error: "Identifiant requis." };
  if (looksLikeEmail(value)) return { ok: true, email: value.toLowerCase() };
  return resolveEmployeeEmailByPhone(value);
}
