/**
 * lib/sugu/support/accounts.ts
 * Création / blocage / suppression de comptes de connexion — SERVEUR UNIQUEMENT.
 *
 * Sugu Express est une application interne : aucune inscription publique. Tous
 * les comptes sont créés par un dev (société, admin support) ou par un
 * gestionnaire (coursier). Les identifiants sont créés dans `auth.users`
 * (projet Supabase PARTAGÉ avec Biolink) avec le client service-role, puis liés
 * à une persona par une ligne `app_sugu.accounts`.
 *
 * ⚠️ Le mot de passe temporaire n'est JAMAIS stocké : il est renvoyé une seule
 *    fois à l'écran de celui qui crée le compte, pour transmission.
 */
import { randomInt } from "node:crypto";
import type { createServiceClient } from "@/lib/supabase/service-client";

type Admin = ReturnType<typeof createServiceClient>;

/** Alphabet sans caractères ambigus (0/O, 1/l/I) : le mot de passe est dicté ou copié. */
const LOWER = "abcdefghijkmnpqrstuvwxyz";
const UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const DIGITS = "23456789";
const SYMBOLS = "!@#%*+-=?";

function pick(alphabet: string): string {
  return alphabet[randomInt(alphabet.length)];
}

/** Mot de passe temporaire robuste (≥ 1 minuscule, majuscule, chiffre, symbole). */
export function generateTemporaryPassword(length = 14): string {
  const all = LOWER + UPPER + DIGITS + SYMBOLS;
  const chars = [pick(LOWER), pick(UPPER), pick(DIGITS), pick(SYMBOLS)];
  while (chars.length < length) chars.push(pick(all));
  // Mélange de Fisher-Yates avec une source cryptographique.
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

/** Durée de blocage « définitif » côté Supabase Auth (≈ 100 ans). */
const BAN_FOREVER = "876000h";

export type CreateAuthUserResult = { ok: true; userId: string } | { ok: false; error: string };

/**
 * Crée l'utilisateur d'authentification (email confirmé : pas de mail de
 * validation, l'accès est remis par le Support). Refuse un email déjà utilisé :
 * le projet Auth est partagé avec Biolink, on ne greffe jamais un rôle Sugu
 * Express sur le compte d'un marchand existant.
 */
export async function createAuthUser(
  admin: Admin,
  input: { email: string; password: string; displayName?: string }
): Promise<CreateAuthUserResult> {
  const { data, error } = await admin.auth.admin.createUser({
    email: input.email,
    password: input.password,
    email_confirm: true,
    user_metadata: input.displayName ? { display_name: input.displayName } : undefined,
  });
  if (!error && data?.user) return { ok: true, userId: data.user.id };

  const message = String(error?.message ?? "").toLowerCase();
  if (message.includes("already") || message.includes("registered") || message.includes("exist")) {
    return { ok: false, error: "Cet email est déjà utilisé par un autre compte (Biolink ou Sugu Express)." };
  }
  if (message.includes("password")) {
    return { ok: false, error: "Mot de passe refusé par le service d'authentification." };
  }
  return { ok: false, error: "Création du compte de connexion impossible." };
}

/** Définit un nouveau mot de passe (réinitialisation par le Support). */
export async function setAuthPassword(admin: Admin, userId: string, password: string): Promise<boolean> {
  const { error } = await admin.auth.admin.updateUserById(userId, { password });
  return !error;
}

/** Email de connexion d'un utilisateur (source de vérité : auth.users). */
export async function getAuthEmail(admin: Admin, userId: string): Promise<string | null> {
  const { data, error } = await admin.auth.admin.getUserById(userId);
  if (error || !data?.user) return null;
  return data.user.email ?? null;
}

/** Bloque / débloque la connexion de plusieurs comptes. Retourne le nombre de succès. */
export async function setAuthBanned(admin: Admin, userIds: string[], banned: boolean): Promise<number> {
  let done = 0;
  for (const id of userIds) {
    const { error } = await admin.auth.admin.updateUserById(id, {
      ban_duration: banned ? BAN_FOREVER : "none",
    });
    if (!error) done += 1;
  }
  return done;
}

/** Supprime définitivement des utilisateurs d'authentification. Retourne le nombre de succès. */
export async function deleteAuthUsers(admin: Admin, userIds: string[]): Promise<number> {
  let done = 0;
  for (const id of userIds) {
    const { error } = await admin.auth.admin.deleteUser(id);
    if (!error) done += 1;
  }
  return done;
}
