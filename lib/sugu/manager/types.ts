/**
 * lib/sugu/manager/types.ts
 * Types « vue » de l'espace gestionnaire Sugu Express.
 * Ces formes sont produites par la couche d'adaptation (queries + mock) et
 * consommées par les pages /company. Aucune donnée brute Supabase ne fuite
 * dans les composants : l'UI ne manipule que ces types stables.
 */
import type {
  CompanyStatus,
  DeliveryStatus,
  IncidentStatus,
  IncidentType,
  PaymentReleaseState,
  ReconciliationStatus,
  VehicleType,
} from "@/lib/supabase/types";

export type { DeliveryStatus, PaymentReleaseState, VehicleType };

/** Filtre de période des statistiques. */
export type StatsPeriod = "7d" | "30d" | "all";

export const PERIODS: Array<{ id: StatsPeriod; label: string }> = [
  { id: "7d", label: "7 jours" },
  { id: "30d", label: "30 jours" },
  { id: "all", label: "Tout" },
];

/** Membre de la flotte (coursier) tel qu'affiché dans l'espace gestionnaire. */
export interface FleetMember {
  id: string;
  name: string;
  phone: string;
  vehicle_type: VehicleType;
  available: boolean;
  active: boolean;
  /** Une livraison vivante est affectée à ce coursier (garde de désactivation). */
  onMission: boolean;
  deliveries_completed: number;
}

/**
 * Ligne de livraison normalisée (jointe order → merchant).
 * Source unique pour les demandes, les statistiques et les clients.
 */
export interface DeliveryRow {
  id: string;
  status: DeliveryStatus;
  computed_fee: number | null;
  distance_km: number | null;
  delivery_employee_id: string | null;
  requested_at: string;
  confirm_deadline: string | null;
  delivered_at: string | null;
  orderRef: string;
  recipientName: string;
  recipientPhone: string;
  merchantId: string | null;
  merchantName: string;
  merchantPhone: string | null;
}

/** Demande de livraison en attente d'une action du gestionnaire. */
export interface DeliveryRequest {
  id: string;
  orderRef: string;
  merchantName: string;
  recipientName: string;
  recipientPhone: string;
  fee: number;
  distanceKm: number | null;
  requestedAt: string;
  confirmDeadline: string | null;
  needsCourier: boolean;
}

/** Statistique par coursier (tableau d'activité). */
export interface CourierStat {
  id: string;
  name: string;
  vehicle_type: VehicleType;
  completedRuns: number;
  revenueXof: number;
  active: boolean;
  available: boolean;
}

/** Agrégats de la page Statistiques. */
export interface ManagerStats {
  completedCount: number;
  successRate: number;
  revenueXof: number;
  averagePerRunXof: number;
  couriers: CourierStat[];
}

/** Client (marchand) associé à l'activité de livraison de la société. */
export interface ManagerClient {
  id: string;
  name: string;
  phone: string | null;
  deliveryCount: number;
  lastDeliveryAt: string | null;
  lastStatus: DeliveryStatus | null;
}

/** Ligne de rapprochement des espèces (W-07, FR-14). */
export interface ReconciliationRow {
  id: string;
  employeeId: string;
  employeeName: string;
  deliveryId: string | null;
  orderRef: string | null;
  expectedAmount: number;
  receivedAmount: number | null;
  discrepancyReason: string | null;
  status: ReconciliationStatus;
  deliveredAt: string | null;
}

/** Notation agrégée d'un coursier (FR-16). */
export interface CourierRating {
  employeeId: string;
  employeeName: string;
  average: number | null;
  count: number;
}

/** État d'approbation + couverture d'une société (W-01, FR-02/03). */
export interface CompanyStanding {
  status: CompanyStatus;
  approvedAt: string | null;
  suspendedAt: string | null;
  zoneCount: number;
}

/**
 * Paramètres self-service du gestionnaire : coordonnées personnelles,
 * informations de la société et rattachement du compte de connexion.
 * `loginEmail` vient de `auth.users` — il n'est jamais modifiable ici.
 */
export interface ManagerSettings {
  companyId: string;
  companyName: string;
  companyContact: string | null;
  managerName: string | null;
  managerPhone: string | null;
  managerEmail: string | null;
  loginEmail: string | null;
  status: CompanyStatus;
  approvedAt: string | null;
  suspendedAt: string | null;
  zoneCount: number;
}

/** Incident visible par le gestionnaire sur une de SES livraisons (FR-15). */
export interface ManagerIncident {
  id: string;
  deliveryId: string;
  orderRef: string;
  courierName: string;
  incidentType: IncidentType;
  incidentStatus: IncidentStatus;
  note: string | null;
  createdAt: string;
  returnedAt: string | null;
  deliveryStatus: DeliveryStatus;
  paymentReleaseState: PaymentReleaseState;
}
