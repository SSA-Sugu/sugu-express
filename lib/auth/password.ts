/**
 * lib/auth/password.ts
 * Garde de première connexion — module PUR, utilisable par le proxy comme par
 * les Server Actions.
 *
 * Les comptes gestionnaires créés par le Support (ou dont le mot de passe est
 * réinitialisé) reçoivent un mot de passe temporaire. Le drapeau est stocké
 * dans `app_metadata` (non modifiable par l'utilisateur) et doit être levé
 * uniquement après l'enregistrement d'un mot de passe personnel.
 */

/** Clé namespacée : le projet Auth est partagé avec Biolink. */
export const MUST_CHANGE_PASSWORD_KEY = "sugu_must_change_password";

/** Page autorisée tant que le mot de passe personnel n'est pas défini. */
export const SET_PASSWORD_PATH = "/set-password";

type PasswordGateUser =
  | {
      app_metadata?: { [key: string]: unknown } | null;
    }
  | null
  | undefined;

/** Vrai si le compte doit encore remplacer son mot de passe temporaire. */
export function needsPasswordSetup(user: PasswordGateUser): boolean {
  return user?.app_metadata?.[MUST_CHANGE_PASSWORD_KEY] === true;
}
