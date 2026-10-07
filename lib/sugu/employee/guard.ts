/**
 * lib/sugu/employee/guard.ts
 * Garde d'autorisation de l'espace livreur Sugu Express (PWA).
 *
 * Règle de sécurité (non négociable) : seul un compte dont la persona est
 * `employee` ET rattaché à un coursier (`employee_id`) peut accéder à
 * l'espace livreur. Un gestionnaire, un marchand ou un compte organisation
 * reçoit « forbidden » — l'accès est refusé côté SERVEUR, pas seulement
 * masqué côté client. Chaque requête de données est ensuite bornée à
 * `employeeId` (voir queries.ts / actions.ts), ce qui empêche toute lecture
 * des missions d'un autre coursier ou des données gestionnaire.
 *
 * Le repli démo (mock.ts) n'affaiblit PAS cette garde : il ne s'applique
 * qu'à la couche données, pour un coursier déjà autorisé dont la base est
 * vide ou non migrée. Il ne donne jamais accès à un non-coursier.
 */
import { cache } from "react";
import { createServiceClient } from "@/lib/supabase/service-client";
import { getCurrentAccount } from "@/lib/sugu/queries";

export type EmployeeAuth =
  | { ok: true; userId: string; employeeId: string; companyId: string }
  | { ok: false; reason: "unauthenticated" | "forbidden" };

/**
 * Résout le coursier courant. Retourne un discriminant (jamais de throw) :
 * les pages traduisent `ok:false` en écran « Accès refusé » ou en redirection.
 *
 * `cache()` (React) mémoïse la résolution par requête : le layout et la page
 * partagent un seul appel d'authentification au lieu de le dupliquer.
 */
export const requireEmployee = cache(async (): Promise<EmployeeAuth> => {
  const { userId, account } = await getCurrentAccount();

  if (!userId) return { ok: false, reason: "unauthenticated" };

  // Persona coursier uniquement.
  if (account?.role !== "employee" || !account.employee_id) {
    return { ok: false, reason: "forbidden" };
  }

  // La ligne coursier porte l'ancrage organisation (company_id) utilisé pour
  // borner les lectures partagées. Un compte orphelin est refusé.
  const admin = createServiceClient();
  const { data: employee, error } = await admin
    .from("delivery_employees")
    .select("id, company_id")
    .eq("id", account.employee_id)
    .maybeSingle();
  if (error) return { ok: false, reason: "forbidden" };
  if (!employee) return { ok: false, reason: "forbidden" };

  return { ok: true, userId, employeeId: employee.id, companyId: employee.company_id };
});
