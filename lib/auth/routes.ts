/**
 * lib/auth/routes.ts
 * Routage par persona — module pur (pas une Server Action).
 *
 * Trois espaces existent : le tableau de bord gestionnaire (web, /company),
 * l'espace livreur (PWA, /employee) et la console Support Sugu (/org). La
 * destination après connexion dépend du rôle `app_sugu.accounts` :
 *   · company      → dash gestionnaire `/company` directement
 *   · employee     → PWA `/employee` directement
 *   · support/org/support_admin → console `/org` directement
 * Chaque espace reste protégé côté serveur par son garde d'autorisation
 * (`lib/sugu/manager/guard`, `lib/sugu/employee/guard`, `lib/sugu/support/guard`)
 * qui rend « Accès refusé » aux comptes d'une autre persona.
 */
import type { PersonaRole } from "@/lib/supabase/types";
import { isSupportRole } from "@/lib/sugu/permissions";

/** Dash gestionnaire (rôle company) : destination directe après login. */
export const MANAGER_HOME = "/company";
export const COMPANY_DASHBOARD = "/company";
export const EMPLOYEE_HOME = "/employee";
export const SUPPORT_HOME = "/org";

/**
 * Accueil d'un compte authentifié selon sa persona. Le Support Sugu
 * (`support`, `org` historique, et `support_admin`) va vers `/org` ;
 * un employé vers la PWA `/employee` ; un gestionnaire vers son dash
 * `/company` directement.
 */
export function homeForRole(role: PersonaRole | null | undefined): string {
  if (role === "employee") return EMPLOYEE_HOME;
  if (isSupportRole(role)) return SUPPORT_HOME;
  return MANAGER_HOME;
}
