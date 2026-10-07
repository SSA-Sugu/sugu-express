/**
 * lib/sugu/integrations/contracts.ts
 * Contrats typés de la couture entre Sugu Express (app_sugu) et la couche
 * commerce Sugu (checkout, génération OTP, détention/libération du paiement
 * produit, confirmation de retour marchand, notation). Ces capacités sont
 * détenues par Sugu (PRD « Integrations and data assumptions ») et vivent hors
 * de ce dépôt (app_biolink / app Sugu). Sugu Express ne fait que les CONSOMMER.
 *
 * Règles garanties par ces contrats :
 *   · BR-10 / FR-12 : le paiement produit n'est libéré que sur OTP valide
 *     (ou résolution Support) — la vérification OTP est côté Sugu.
 *   · BR-13 : la valeur de l'OTP n'est jamais stockée dans app_sugu.
 *   · BR-12 : le retour marchand est confirmé dans Sugu.
 *   · FR-16 : la notation du coursier est capturée côté client Sugu.
 *
 * `orderRef` = référence de la commande Sugu/Biolink (`orders.biolink_order_id`).
 */

/** Résultat de la vérification d'un OTP de livraison. */
export interface OtpVerificationResult {
  valid: boolean;
  /** Jeton à rejouer pour libérer le paiement produit (si `valid`). */
  releaseToken?: string;
  /** Motif lisible en cas d'échec (journalisé, jamais la valeur OTP). */
  reason?: "invalid_code" | "expired" | "not_found" | "upstream_error";
}

/** Résultat d'une libération de paiement produit. */
export interface PaymentReleaseResult {
  released: boolean;
  reason?: string;
}

/** Coordonnées du magasin marchand (Sugu settings). */
export interface MerchantStoreCoords {
  lat: number | null;
  lng: number | null;
}

/**
 * Contrat de la couche commerce Sugu. Implémenté par `adapter.ts` :
 * appel HTTP/RPC réel si configuré, sinon adaptateur local déterministe
 * (auto-cohérence + tests) — voir `SuguCommerceAdapter`.
 */
export interface SuguCommerce {
  /** Vérifie le code OTP saisi par le coursier (W-05, FR-12, BR-09). */
  verifyDeliveryOtp(orderRef: string, code: string): Promise<OtpVerificationResult>;
  /** Libère le paiement produit détenu vers le marchand (BR-10). */
  releaseProductPayment(orderRef: string, releaseToken?: string): Promise<PaymentReleaseResult>;
  /** Confirme le retour d'une commande au marchand (W-06, BR-12). */
  confirmMerchantReturn(orderRef: string): Promise<{ confirmed: boolean }>;
  /** Enregistre la notation client du coursier (FR-16). */
  submitRating(orderRef: string, rating: number, comment?: string | null): Promise<{ recorded: boolean }>;
  /** Lit les coordonnées du magasin marchand (W-02). */
  getMerchantStoreCoords(biolinkStoreId: string): Promise<MerchantStoreCoords | null>;
}
