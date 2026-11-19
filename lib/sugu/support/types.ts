/**
 * lib/sugu/support/types.ts
 * Types « vue » de la surface Support Sugu (litiges, sociétés, équipe, journal).
 * Ces formes sont produites par `queries.ts` et consommées par `app/org` :
 * aucune donnée brute Supabase ne fuite dans les composants.
 */
import type {
  CompanyStatus,
  DeliveryStatus,
  IncidentStatus,
  IncidentType,
  PaymentReleaseState,
  ResolutionKind,
} from "@/lib/supabase/types";

export type { CompanyStatus, DeliveryStatus, IncidentStatus, IncidentType, PaymentReleaseState, ResolutionKind };

/** Entrée de la chronologie d'un litige (issue du journal d'audit). */
export interface DisputeEvent {
  id: string;
  action: string;
  actorName: string;
  summary: string;
  createdAt: string;
}

/** Ligne de la file Support : litige + contexte livraison. */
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
  resolutionKind: ResolutionKind | null;
  resolvedAt: string | null;
  resolvedByName: string | null;
  /* Prise en charge */
  claimedById: string | null;
  claimedByName: string | null;
  claimedAt: string | null;
  /* Contexte de la livraison (état réel, jamais recalculé côté client). */
  deliveryStatus: DeliveryStatus;
  paymentReleaseState: PaymentReleaseState;
  otpAttempts: number;
  deliveryFee: number | null;
  recipientName: string | null;
  merchantName: string | null;
  companyId: string | null;
  companyName: string | null;
  courierName: string | null;
  /* Coordonnées pour joindre les parties (WhatsApp / appel) */
  companyPhone: string | null;
  courierPhone: string | null;
  merchantPhone: string | null;
  recipientPhone: string | null;
  /** OTP épuisé — le Support doit libérer ou bloquer le paiement (BR-13). */
  awaitingOtpDecision: boolean;
  /** Retour physique en attente de confirmation marchand (BR-12). */
  awaitingMerchantConfirm: boolean;
  /** Chronologie (prise en charge, notes, décision), du plus ancien au plus récent. */
  timeline: DisputeEvent[];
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
  managerName: string | null;
  managerPhone: string | null;
  managerEmail: string | null;
  /** Localisation de base optionnelle (signal faible de dispatch). */
  lat: number | null;
  lng: number | null;
  status: CompanyStatus;
  approvedAt: string | null;
  suspendedAt: string | null;
  archivedAt: string | null;
  createdAt: string;
  zoneCount: number;
  courierCount: number;
  /** Livraisons rattachées (toutes issues) — sert à choisir supprimer vs archiver. */
  deliveriesCount: number;
  deliveredCount: number;
  /** Offres reçues (toutes issues) — un historique d'offres impose aussi l'archivage. */
  offersCount: number;
}

/** Compte de l'équipe Support (dev principal ou admin). */
export interface SupportMember {
  id: string;
  role: "owner" | "admin";
  displayName: string;
  email: string | null;
  phone: string | null;
  active: boolean;
  createdAt: string | null;
  deactivatedAt: string | null;
}

/** Entrée du journal d'audit. */
export interface AuditEntry {
  id: string;
  action: string;
  actorName: string;
  actorRole: string;
  targetType: string;
  targetId: string | null;
  summary: string;
  createdAt: string;
}

/** Décision Support sur un incident OTP épuisé (BR-13). */
export interface OtpResolution {
  /** `release` = libérer le paiement produit ; `block` = le bloquer. */
  decision: "release" | "block";
  reason: string;
}

/** Résolution d'un litige « classique » (hors OTP / retour marchand). */
export interface IncidentResolution {
  kind: Extract<ResolutionKind, "resolved" | "no_action" | "founded">;
  reason: string;
}

/** Libellés des issues de litige. */
export const RESOLUTION_KIND_LABELS: Record<ResolutionKind, string> = {
  resolved: "Résolu avec les parties",
  no_action: "Sans suite",
  founded: "Réclamation fondée",
  payment_released: "Paiement libéré",
  payment_blocked: "Paiement bloqué",
  return_confirmed: "Retour confirmé",
};

/** Identifiants remis UNE SEULE FOIS au dev à la création / réinitialisation d'un compte. */
export interface IssuedCredentials {
  /** Libellé du compte (nom de société ou nom de l'admin). */
  label: string;
  recipientName: string;
  recipientPhone: string | null;
  /** Email réel de connexion. `null` pour un coursier identifié par téléphone. */
  email: string | null;
  /** Identifiant saisi à l'écran de connexion (téléphone pour un coursier). */
  loginIdentifier: string;
  password: string;
  loginUrl: string;
  kind: "company" | "support_admin" | "courier";
}

/** Réglages du support (numéro WhatsApp Business unique). */
export interface SupportSettings {
  whatsappNumber: string | null;
}
