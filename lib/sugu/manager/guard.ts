/**
 * lib/sugu/manager/guard.ts
 * Garde d'autorisation de l'espace gestionnaire Sugu Express.
 *
 * Règle de sécurité (non négociable) : seul un compte dont la persona est
 * `company` ET rattaché à une société (`company_id`) peut accéder au tableau
 * de bord gestionnaire. Un employé, un marchand ou un compte organisation
 * reçoit « forbidden » — l'accès est refusé côté SERVEUR, pas seulement masqué
 * côté client. Chaque requête de données est ensuite bornée à `companyId`
 * (voir queries.ts), ce qui empêche toute fuite inter-sociétés.
 *
 * Le repli démo (mock.ts) n'affaiblit PAS cette garde : il ne s'applique qu'à
 * la couche données, pour un gestionnaire déjà autorisé dont la base est vide
 * ou non migrée. Il ne donne jamais accès à un non-gestionnaire.
 */
import { cache } from "react";
import { getCurrentAccount } from "@/lib/sugu/queries";

export type ManagerAuth =
  | { ok: true; userId: string; companyId: string; demo: false }
  | { ok: false; reason: "unauthenticated" | "forbidden" };

/**
 * Résout le gestionnaire courant. Retourne un discriminant (jamais de throw) :
 * les pages traduisent `ok:false` en écran « Accès refusé » ou en redirection.
 *
 * `cache()` (React) mémoïse la résolution par requête : le layout et la page
 * partagent un seul appel d'authentification au lieu de le dupliquer.
 */
export const requireCompanyManager = cache(async (): Promise<ManagerAuth> => {
  const { userId, account } = await getCurrentAccount();

  if (!userId) return { ok: false, reason: "unauthenticated" };

  // Persona gestionnaire de société de livraison uniquement.
  if (account?.role !== "company" || !account.company_id) {
    return { ok: false, reason: "forbidden" };
  }

  return { ok: true, userId, companyId: account.company_id, demo: false };
});
