/**
 * types/sugu.ts
 * Formes "vue" (jointes) utilisées par les écrans Sugu Express.
 * Convention de nommage verrouillée :
 *   · `merchant`  = le client de la société de livraison (boutique Biolink).
 *   · `recipient` = la personne qui reçoit le colis et paie la livraison.
 */

import type {
  DeliveryStatus,
  PersonaRole,
  ExpressSender,
  ConversationKind,
  VehicleType,
  CompanyStatus,
  OfferResponse,
  PaymentReleaseState,
  IncidentType,
  IncidentStatus,
  ReconciliationStatus,
} from "@/lib/supabase/types";

export type {
  DeliveryStatus,
  PersonaRole,
  ExpressSender,
  ConversationKind,
  VehicleType,
  CompanyStatus,
  OfferResponse,
  PaymentReleaseState,
  IncidentType,
  IncidentStatus,
  ReconciliationStatus,
} from "@/lib/supabase/types";

export interface Merchant {
  id: string;
  biolink_store_id: string;
  name: string;
  contact: string | null;
  status: string;
  lat?: number | null;
  lng?: number | null;
}

export interface DeliveryEmployee {
  id: string;
  company_id: string;
  name: string;
  contact: string | null;
  vehicle_type: VehicleType;
  available: boolean;
  active: boolean;
  deliveries_completed: number;
}

export interface DeliveryCompany {
  id: string;
  owner_id: string | null;
  name: string;
  contact: string | null;
  lat: number | null;
  lng: number | null;
  /** @deprecated Le prix client est désormais un palier fixe (BR-02, FR-06). */
  per_km_rate: number;
  /** @deprecated Le prix client est désormais un palier fixe (BR-02, FR-06). */
  min_fee: number;
  monthly_invoice_total: number;
  /** Approbation Sugu : seule une société `approved` reçoit des offres (FR-02). */
  status: CompanyStatus;
  approved_at: string | null;
  suspended_at: string | null;
  employees?: DeliveryEmployee[];
  zones?: ServiceZone[];
}

/** Zone de couverture déclarée par une société (FR-03, BR-04) — bbox. */
export interface ServiceZone {
  id: string;
  company_id: string;
  name: string;
  min_lat: number;
  min_lng: number;
  max_lat: number;
  max_lng: number;
}

export interface SuguOrder {
  id: string;
  biolink_order_id: string;
  merchant_id: string;
  recipient_name: string;
  recipient_phone: string;
  lat: number | null;
  lng: number | null;
  fulfillment_type: "delivery" | "pickup";
  payment_status: string;
  synced_at: string;
  delivery?: Delivery | null;
}

export interface Delivery {
  id: string;
  order_id: string;
  distance_km: number | null;
  computed_fee: number | null;
  delivery_company_id: string | null;
  delivery_employee_id: string | null;
  status: DeliveryStatus;
  requested_at: string;
  confirm_deadline: string | null;
  confirmed_at: string | null;
  delivered_at: string | null;
  /** Points d'étape coursier (migration 004) — l'étape courante en est dérivée. */
  route_to_pickup_at: string | null;
  picked_up_at: string | null;
  route_to_client_at: string | null;
  /** OTP + libération du paiement produit (migration 005, BR-09/10). */
  otp_verified_at: string | null;
  otp_attempts: number;
  otp_locked_until: string | null;
  payment_release_state: PaymentReleaseState;
  /** Atteste que le coursier a encaissé les frais de livraison espèces (BR-09). */
  cash_collected: boolean;
  returned_at: string | null;
  /** ETA de démo (affichage uniquement, jamais dérivé de données réelles). */
  eta_min?: number | null;
  order?: SuguOrder;
  company?: DeliveryCompany | null;
  employee?: DeliveryEmployee | null;
}

/** Offre de dispatch séquentielle adressée à une société (FR-08, BR-05). */
export interface DeliveryOffer {
  id: string;
  delivery_id: string;
  company_id: string;
  rank: number;
  score: number | null;
  offered_at: string;
  expires_at: string;
  response: OfferResponse;
  responded_at: string | null;
}

export interface Account {
  id: string;
  role: PersonaRole;
  merchant_id: string | null;
  company_id: string | null;
  employee_id: string | null;
}

export interface PlatformSettings {
  confirm_window_minutes: number;
  platform_fee_per_delivery: number;
  /** Fenêtre d'acceptation d'une offre de dispatch (2 min — FR-08, BR-05). */
  offer_window_minutes: number;
  /** Distance march→client au-delà de laquelle la livraison est indisponible. */
  max_distance_km: number;
}

export interface ExpressConversation {
  id: string;
  merchant_id: string;
  employee_id: string;
  delivery_id: string | null;
  /** Toujours `merchant` depuis la migration 007 : le coursier n'échange dans
      l'app qu'avec la boutique de retrait ; le destinataire se contacte par
      appel, sans fil intégré. */
  kind: ConversationKind;
  merchant?: Merchant;
  employee?: DeliveryEmployee;
}

/** Signalement de problème par le coursier sur une livraison (migration 004/005). */
export interface DeliveryIncident {
  id: string;
  delivery_id: string;
  employee_id: string;
  note: string | null;
  /** Type d'incident confirmé par le PRD (W-06, FR-15). */
  type: IncidentType;
  status: IncidentStatus;
  resolved_by: string | null;
  resolution_note: string | null;
  returned_at: string | null;
  merchant_confirmed_at: string | null;
  created_at: string;
  resolved_at: string | null;
}

/** Rapprochement des espèces collectées par un coursier (W-07, FR-14). */
export interface CashReconciliation {
  id: string;
  company_id: string;
  delivery_id: string | null;
  employee_id: string;
  expected_amount: number;
  received_amount: number | null;
  discrepancy_reason: string | null;
  status: ReconciliationStatus;
  reconciled_by: string | null;
  reconciled_at: string | null;
  created_at: string;
  employee?: DeliveryEmployee | null;
}

/** Notation optionnelle du coursier par le client (FR-16). */
export interface DeliveryRating {
  id: string;
  delivery_id: string;
  employee_id: string;
  rating: number;
  comment: string | null;
  created_at: string;
}

export interface ExpressMessage {
  id: string;
  conversation_id: string;
  sender_role: ExpressSender;
  content: string;
  created_at: string;
}

/** Libellés français des statuts de livraison. */
export const DELIVERY_STATUS_LABELS: Record<DeliveryStatus, string> = {
  requested: "En attente de société",
  pending_company_confirm: "Confirmation société…",
  assigned: "Affectée",
  delivered: "Livrée",
  closed: "Clôturée",
  no_capacity: "Aucune capacité disponible",
  otp_pending_support: "OTP non confirmé — assistance requise",
  returned: "Retournée au marchand",
  cancelled: "Annulée (commande annulée)",
  incident: "Incident en cours",
};
