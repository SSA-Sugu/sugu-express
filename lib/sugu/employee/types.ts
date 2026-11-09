/**
 * lib/sugu/employee/types.ts
 * Types « vue » de l'espace livreur (PWA) Sugu Express.
 *
 * Ces formes sont produites par la couche d'adaptation (queries + mock) et
 * consommées par les pages /employee. Aucune donnée brute Supabase ne fuite
 * dans les composants : l'UI ne manipule que ces types stables.
 *
 * Convention de nommage verrouillée (héritée) :
 *   · `merchant`   = la boutique chez qui le coursier retire le colis ;
 *   · `recipient`  = le destinataire (« Client » dans l'UI livreur).
 *
 * Étape de mission : DÉRIVÉE des horodatages de la livraison (migration 004),
 * jamais stockée. Chaque point d'étape est un timestamp auditable :
 *   confirmed_at → route_to_pickup_at → picked_up_at → route_to_client_at → delivered_at
 */
import type {
  ConversationKind,
  DeliveryStatus,
  ExpressSender,
  IncidentType,
  PaymentReleaseState,
  VehicleType,
} from "@/lib/supabase/types";

export type { ConversationKind, DeliveryStatus, ExpressSender, IncidentType, PaymentReleaseState, VehicleType };

/**
 * Étape courante d'une mission, dérivée de ses horodatages et de son statut.
 * `blocked` couvre les issues non terminales qui exigent le Support Sugu
 * (OTP épuisé, incident ouvert) ; `returned` le retour marchand (BR-12).
 */
export type MissionStep =
  | "assigned"
  | "to_pickup"
  | "picked_up"
  | "to_client"
  | "blocked"
  | "delivered"
  | "returned"
  | "cancelled";

/**
 * Point d'étape écrivable par `advanceMission` (l'action d'une étape à l'autre).
 * `delivered` est EXCLU : la livraison ne se confirme plus par un simple jalon
 * mais exige un OTP client valide via `submitDeliveryOtp` (BR-09, FR-11/12).
 */
export type Checkpoint = "to_pickup" | "picked_up" | "to_client";

export const MISSION_STEP_LABELS: Record<MissionStep, string> = {
  assigned: "Mission assignée",
  to_pickup: "En route vers le restaurant",
  picked_up: "Commande récupérée",
  to_client: "En route vers le client",
  blocked: "Mission bloquée — assistance Sugu requise",
  delivered: "Commande livrée",
  returned: "Commande retournée au marchand",
  cancelled: "Mission annulée (commande annulée)",
};

/**
 * Statuts de livraison en LECTURE SEULE pour le coursier : la mission est
 * terminée ou bloquée, le fil de discussion n'accepte plus de nouveaux
 * messages (FR-17, BR-16). Source de vérité partagée par l'action serveur
 * `sendEmployeeMessage` et l'interface (`thread-view`).
 */
export const READ_ONLY_STATUSES: ReadonlySet<string> = new Set([
  "delivered",
  "closed",
  "returned",
  "cancelled",
  "no_capacity",
  "otp_pending_support",
]);

/** La mission est-elle en lecture seule ? (fil de discussion figé) */
export function isReadOnlyStatus(status: string | null | undefined): boolean {
  return status != null && READ_ONLY_STATUSES.has(status);
}

/** Action CTA affichée pour faire avancer la mission d'une étape (hors OTP). */
export const CHECKPOINT_CTA: Record<"assigned" | "to_pickup" | "picked_up", { checkpoint: Checkpoint; label: string }> = {
  assigned: { checkpoint: "to_pickup", label: "Démarrer vers le restaurant" },
  to_pickup: { checkpoint: "picked_up", label: "Confirmer la récupération" },
  picked_up: { checkpoint: "to_client", label: "Démarrer vers le client" },
};

/**
 * CTA de l'étape finale : la confirmation de livraison passe par la saisie du
 * code OTP communiqué par le client (W-05, BR-09). Jamais un jalon direct.
 */
export const OTP_CTA = {
  label: "Saisir le code client",
  hint: "Demandez au client le code de confirmation reçu par SMS, puis saisissez-le pour clôturer la livraison.",
} as const;

/** Libellés français des types d'incident déclarables par le coursier (FR-15). */
export const INCIDENT_TYPE_LABELS: Record<IncidentType, string> = {
  client_injoignable: "Client injoignable",
  client_absent_refus: "Client absent / refuse la commande",
  marchand_indisponible: "Marchand indisponible",
  commande_incorrecte: "Commande incorrecte ou incomplète",
  otp_invalide: "Code OTP invalide",
  securite_vehicule: "Problème de sécurité / véhicule",
  autre: "Autre",
};

/**
 * Types d'incident proposés au coursier sur la carte mission (`otp_invalide`
 * est créé automatiquement par le flux OTP, jamais déclaré à la main).
 */
export const REPORTABLE_INCIDENT_TYPES: IncidentType[] = [
  "client_injoignable",
  "client_absent_refus",
  "marchand_indisponible",
  "commande_incorrecte",
  "securite_vehicule",
  "autre",
];

/**
 * Incidents déclenchant un RETOUR de la commande au marchand (W-06, BR-12) :
 * la mission passe en `returned` et attend la confirmation marchand.
 */
export const RETURNABLE_INCIDENT_TYPES: ReadonlySet<IncidentType> = new Set<IncidentType>([
  "client_injoignable",
  "client_absent_refus",
  "marchand_indisponible",
  "commande_incorrecte",
]);

/** Mission complète (carte active ou à venir). */
export interface Mission {
  id: string;
  /** Référence courte affichée, ex. « #SU-1A2B3C4D ». */
  orderRef: string;
  status: DeliveryStatus;
  step: MissionStep;
  fee: number | null;
  distanceKm: number | null;
  merchantName: string;
  merchantPhone: string | null;
  merchantLat: number | null;
  merchantLng: number | null;
  /** Prénom du destinataire (politique de confidentialité). */
  recipientFirstName: string;
  recipientPhone: string | null;
  dropLat: number | null;
  dropLng: number | null;
  assignedAt: string | null;
  hasIncident: boolean;
  /** Type du dernier incident ouvert (affichage du motif côté coursier). */
  openIncidentType?: IncidentType | null;
  /* Horodatages d'étape (audit) */
  routeToPickupAt: string | null;
  pickedUpAt: string | null;
  routeToClientAt: string | null;
  deliveredAt: string | null;
  /* OTP + libération du paiement produit (BR-09/10, FR-12) */
  otpVerifiedAt?: string | null;
  otpAttempts?: number;
  otpLockedUntil?: string | null;
  paymentReleaseState?: PaymentReleaseState;
  cashCollected?: boolean;
  returnedAt?: string | null;
  /* Suivi spécifique paiement à la livraison (COD) vs en ligne */
  isCod?: boolean;
  /** Produits réglés par lien LigdiCash (jamais une remise d'espèces). */
  isCodPaidOnline?: boolean;
  /**
   * Lien de paiement des produits remis au coursier (COD non réglée, dès
   * l'attribution → livrée). `codPaymentLinkAvailable` = le lien doit
   * être affiché ; `codPaymentUrl` = l'URL prête à l'emploi (`null` si la
   * configuration Biolink est inutilisable : le coursier peut alors la
   * redemander). `codPaymentStage` pilote le texte de la carte.
   */
  codPaymentLinkAvailable?: boolean;
  /** Lien déjà construit avec la mission, prêt à envoyer au client. */
  codPaymentUrl?: string | null;
  /** `on_route` dès l'attribution, `delivered` après le code client. */
  codPaymentStage?: "on_route" | "delivered" | null;
  productTotal?: number;
  merchantCashAmount?: number;
  merchantCashCollected?: boolean;
  merchantCashRemittedAt?: string | null;
}

/** Ligne compacte d'historique / de file d'attente. */
export interface MissionSummary {
  id: string;
  orderRef: string;
  merchantName: string;
  recipientFirstName: string;
  status: DeliveryStatus;
  step: MissionStep;
  fee: number | null;
  /** Date de référence (livraison ou affectation). */
  at: string | null;
}

/**
 * Client (destinataire) du carnet du coursier, limité à SON contexte de
 * livraison. `phone` n'est renseigné QUE lorsqu'une mission active est en
 * cours pour ce client — jamais pour les missions passées.
 */
export interface ClientContact {
  key: string;
  /** Ex. « Mariam O. » — prénom + initiale, jamais l'identité complète inutile. */
  displayName: string;
  deliveryCount: number;
  lastStatus: DeliveryStatus | null;
  lastAt: string | null;
  lastOrderRef: string | null;
  /** Dernier point de retrait (contexte de zone). */
  merchantName: string | null;
  active: boolean;
  activeDeliveryId: string | null;
  phone: string | null;
}

/** Résumé d'un fil de conversation (liste Messages) — fil MARCHAND uniquement. */
export interface ConversationSummary {
  id: string;
  /** Toujours `merchant` : le seul fil du coursier dans l'app (migration 007). */
  kind: ConversationKind;
  /** Nom de la boutique, ex. « Chez Awa ». */
  title: string;
  orderRef: string | null;
  deliveryId: string | null;
  activeMission: boolean;
  missionStatus: DeliveryStatus | null;
  lastMessage: string | null;
  lastMessageAt: string | null;
  lastSenderRole: ExpressSender | null;
  /** Appel rapide vers le point de retrait (contact marchand). */
  phone: string | null;
}

/** Élément du fil détaillé : message ou ligne système (point d'étape). */
export interface ThreadItem {
  id: string;
  kind: "message" | "system";
  /** Écrit par le coursier lui-même. */
  mine: boolean;
  content: string;
  at: string;
}

/** Fil complet (page conversation). */
export interface ThreadView {
  conversation: ConversationSummary;
  items: ThreadItem[];
}

/** Statistiques personnelles du coursier (page Profil). */
export interface EmployeeStats {
  deliveredTotal: number;
  deliveredThisWeek: number;
  /** 0–100 ; null si aucune mission attribuée pour l'instant. */
  successRate: number | null;
  /** Durée moyenne affectation → livraison ; null si horodatages insuffisants. */
  avgMinutesPerRun: number | null;
  /** Note moyenne attribuée par les clients (1–5) ; null si aucune note (FR-16). */
  ratingAverage: number | null;
}

/** Identité du coursier (en-tête, profil). */
export interface EmployeeProfile {
  id: string;
  name: string;
  firstName: string;
  phone: string | null;
  vehicleType: VehicleType;
  available: boolean;
  active: boolean;
  companyName: string;
}
