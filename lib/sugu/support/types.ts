/**
 * lib/sugu/support/types.ts
 * Types « vue » de la surface Support Sugu (file d'incidents + sociétés).
 * Ces formes sont produites par `queries.ts` et consommées par `app/org` :
 * aucune donnée brute Supabase ne fuite dans les composants.
 */
import type {
  CompanyStatus,
  DeliveryStatus,
  IncidentStatus,
  IncidentType,
  PaymentReleaseState,
} from "@/lib/supabase/types";

export type { CompanyStatus, DeliveryStatus, IncidentStatus, IncidentType, PaymentReleaseState };

/** Ligne de la file Support : incident + contexte livraison (lecture seule). */
export interface SupportIncident {
  id: string;
  deliveryId: string;
  orderRef: string;
  incidentType: IncidentType;
  incidentStatus: IncidentStatus;
  note: string | null;
  createdAt: string;
  returnedAt: string | null;
  merchantConfirmedAt: string | null;
  resolutionNote: string | null;
  resolvedAt: string | null;
  /* Contexte de la livraison (état réel, jamais recalculé côté client). */
  deliveryStatus: DeliveryStatus;
  paymentReleaseState: PaymentReleaseState;
  otpAttempts: number;
  recipientName: string | null;
  merchantName: string | null;
  companyName: string | null;
  courierName: string | null;
  /** OTP épuisé — le Support doit libérer ou bloquer le paiement (BR-13). */
  awaitingOtpDecision: boolean;
  /** Retour physique en attente de confirmation marchand (BR-12). */
  awaitingMerchantConfirm: boolean;
}

/** File Support : à traiter puis historique. */
export interface SupportQueue {
  open: SupportIncident[];
  resolved: SupportIncident[];
}

/** Société telle que supervisée par le Support (W-01, FR-02). */
export interface SupportCompany {
  id: string;
  name: string;
  contact: string | null;
  status: CompanyStatus;
  approvedAt: string | null;
  suspendedAt: string | null;
  zoneCount: number;
  courierCount: number;
}

/** Décision Support sur un incident OTP épuisé (BR-13). */
export interface OtpResolution {
  /** `release` = libérer le paiement produit ; `block` = le bloquer. */
  decision: "release" | "block";
  reason: string;
}
