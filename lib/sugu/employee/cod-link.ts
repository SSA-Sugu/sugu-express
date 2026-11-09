/**
 * lib/sugu/employee/cod-link.ts
 * Lien de paiement des produits d'une commande « paiement à la livraison »
 * (COD) remis AU COURSIER pendant sa course — module PUR (aucun accès base,
 * aucun import runtime) : il est aussi exécuté tel quel par
 * `scripts/verify-cod-courier-link.mjs` (node --experimental-strip-types).
 *
 * Parcours (PRD « flux de commande », commande COD livrée par Sugu Express) :
 *   · le lien (`/cod-pay/<commande>` sur Biolink, paiement LigdiCash des PRODUITS
 *     uniquement) arrive DANS la mission du coursier — il n'a plus à le générer ;
 *   · il lui est remis dès que la course lui est attribuée, avec les coordonnées
 *     du client dans la mission ;
 *   · à la remise, soit le client règle les produits avec ce lien, soit il donne
 *     les espèces et le coursier règle LUI-MÊME le marchand avec le même lien ;
 *   · les frais de livraison restent en espèces ;
 *   · la clôture passe TOUJOURS par le code (OTP) du client — inchangé.
 * Dès qu'un paiement est enregistré (`payment_reference`), le lien disparaît.
 */
import type { MissionStep } from "./types";

/**
 * Moment de la course où le lien est remis au coursier.
 *   · `on_route`  : mission attribuée jusqu'à la remise ;
 *   · `delivered` : code client validé, il reste à régler le marchand.
 * Pour ne le remettre qu'APRÈS la récupération, retirez `assigned` et `to_pickup`.
 */
export type CodLinkStage = "on_route" | "delivered";

export const COD_LINK_STEPS: Readonly<Partial<Record<MissionStep, CodLinkStage>>> = {
  assigned: "on_route",
  to_pickup: "on_route",
  picked_up: "on_route",
  to_client: "on_route",
  delivered: "delivered",
};

/**
 * Étape de remise du lien pour une mission, ou `null` quand il ne doit pas
 * être affiché : commande non COD, déjà réglée (référence de paiement), ou
 * course pas encore attribuée (bloquée, retournée, annulée).
 */
export function codLinkStage(input: {
  step: MissionStep;
  isCod: boolean;
  paymentReference: string | null | undefined;
}): CodLinkStage | null {
  if (!input.isCod || input.paymentReference) return null;
  return COD_LINK_STEPS[input.step] ?? null;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * URL publique du lien de paiement d'une commande Biolink, ou `null` si la
 * configuration est inutilisable (jamais de lien approximatif).
 *   · `baseUrl`    : `BIOLINK_APP_URL` (URL publique de l'application Biolink) ;
 *   · `production` : HTTPS obligatoire ; HTTP toléré uniquement hors production.
 */
export function buildCodPaymentUrl(
  biolinkOrderId: string | null | undefined,
  config: { baseUrl: string | null | undefined; production: boolean }
): string | null {
  if (!biolinkOrderId || !UUID_PATTERN.test(biolinkOrderId)) return null;
  if (!config.baseUrl) return null;

  let base: URL;
  try {
    base = new URL(config.baseUrl);
  } catch {
    return null;
  }
  if (base.protocol !== "https:" && !(base.protocol === "http:" && !config.production)) {
    return null;
  }
  return new URL(`/cod-pay/${biolinkOrderId}`, base).toString();
}
