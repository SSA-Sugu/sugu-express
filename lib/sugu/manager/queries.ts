/**
 * lib/sugu/manager/queries.ts
 * Couche d'adaptation données de l'espace gestionnaire Sugu Express.
 *
 * Deux niveaux :
 *  1. Des fonctions PURES de calcul (computeManagerStats, computeManagerClients,
 *     toDeliveryRequests, filterRowsByPeriod) — aucune dépendance réseau, elles
 *     transforment des `DeliveryRow[]` / `FleetMember[]` en types « vue ».
 *  2. Des loaders serveur bornés à `companyId` (getFleet, getDeliveryRows, …)
 *     qui lisent uniquement la base réelle via le client service-role : aucune
 *     donnée de démonstration, les états vides reflètent `app_sugu`.
 *
 * Propriété de sécurité : CHAQUE lecture réelle est filtrée par `company_id` /
 * `delivery_company_id`. Le garde `requireCompanyManager()` (guard.ts) garantit
 * en amont que seul le gestionnaire de cette société atteint ces loaders.
 *
 * Les composants CLIENTS n'importent jamais ce module (il touche au service
 * role) : ils reçoivent des types « vue » sérialisables depuis les pages et
 * appellent les actions de `actions.ts`.
 */
import { createServiceClient } from "@/lib/supabase/service-client";
import { friendlyDbError, getPlatformSettings } from "@/lib/sugu/queries";
import { shortId, toVehicleType } from "@/lib/sugu/format";
import { getAuthEmail } from "@/lib/sugu/support/accounts";
import type { CompanyStatus, DeliveryStatus } from "@/lib/supabase/types";
import type {
  CourierStat,
  CourierRating,
  CompanyStanding,
  DeliveryRequest,
  DeliveryRow,
  FleetMember,
  ManagerClient,
  ManagerIncident,
  ManagerSettings,
  ManagerStats,
  ReconciliationRow,
  StatsPeriod,
} from "./types";

/** Statuts terminaux considérés comme « course complétée ». */
const COMPLETED_STATUSES: DeliveryStatus[] = ["delivered", "closed"];

/** Commission plateforme par livraison (défaut du schéma `platform_settings`). */
const DEFAULT_PLATFORM_FEE = 100;

/* ─────────────────────────────────────────────────────────────
   Calculs purs (agrégats des vues gestionnaire)
   ───────────────────────────────────────────────────────────── */

/** Fenêtre temporelle : 7 jours, 30 jours ou tout l'historique. */
export function filterRowsByPeriod(rows: DeliveryRow[], period: StatsPeriod): DeliveryRow[] {
  if (period === "all") return rows;
  const days = period === "7d" ? 7 : 30;
  const since = Date.now() - days * 86_400_000;
  return rows.filter((r) => new Date(r.requested_at).getTime() >= since);
}

/**
 * Revenu net = frais de livraison encaissés − commission plateforme.
 * Cohérent avec la logique métier existante (`getMonthlyInvoice` : la société
 * reverse `platform_fee_per_delivery` par livraison aboutie). Jamais négatif.
 */
function netRevenue(grossXof: number, completedRuns: number, platformFee: number): number {
  return Math.max(0, grossXof - completedRuns * platformFee);
}

/**
 * Agrégats de la page Statistiques.
 *  · completedCount  : livraisons `delivered` / `closed` de la période.
 *  · successRate     : complétées / (complétées + encore en mission). Sans
 *                      état d'échec dans le modèle Sugu, une mission en cours
 *                      est la seule issue « non encore aboutie » honnête.
 *  · revenueXof      : net des frais (voir netRevenue).
 *  · averagePerRunXof: net moyen par course complétée.
 *  · couriers        : activité par équipier (revenu net attribué), triée.
 */
export function computeManagerStats(
  rows: DeliveryRow[],
  fleet: FleetMember[],
  platformFee: number,
  period: StatsPeriod
): ManagerStats {
  const scoped = filterRowsByPeriod(rows, period);
  const completed = scoped.filter((r) => COMPLETED_STATUSES.includes(r.status));
  const inProgress = scoped.filter((r) => r.status === "assigned");

  const completedCount = completed.length;
  const attempted = completedCount + inProgress.length;
  const successRate = attempted > 0 ? Math.round((completedCount / attempted) * 100) : 100;

  const grossXof = completed.reduce((sum, r) => sum + (r.computed_fee ?? 0), 0);
  const revenueXof = netRevenue(grossXof, completedCount, platformFee);
  const averagePerRunXof = completedCount > 0 ? Math.round(revenueXof / completedCount) : 0;

  const couriers: CourierStat[] = fleet
    .map((member) => {
      const mine = completed.filter((r) => r.delivery_employee_id === member.id);
      const mineGross = mine.reduce((sum, r) => sum + (r.computed_fee ?? 0), 0);
      return {
        id: member.id,
        name: member.name,
        vehicle_type: member.vehicle_type,
        completedRuns: mine.length,
        revenueXof: netRevenue(mineGross, mine.length, platformFee),
        active: member.active,
        available: member.available,
      };
    })
    .sort((a, b) => b.completedRuns - a.completedRuns || b.revenueXof - a.revenueXof);

  return { completedCount, successRate, revenueXof, averagePerRunXof, couriers };
}

/**
 * Clients (marchands) associés à l'activité de livraison de la société.
 * Vue volontairement sobre : nom, téléphone, volume de courses, dernière
 * livraison et son état. Ni CRM, ni portail client.
 */
export function computeManagerClients(rows: DeliveryRow[]): ManagerClient[] {
  type Acc = ManagerClient & { lastRequestedAt: number };
  const byMerchant = new Map<string, Acc>();

  for (const r of rows) {
    if (!r.merchantId) continue;
    const t = new Date(r.requested_at).getTime();
    let entry = byMerchant.get(r.merchantId);
    if (!entry) {
      entry = {
        id: r.merchantId,
        name: r.merchantName,
        phone: r.merchantPhone,
        deliveryCount: 0,
        lastDeliveryAt: null,
        lastStatus: null,
        lastRequestedAt: -Infinity,
      };
      byMerchant.set(r.merchantId, entry);
    }
    entry.deliveryCount += 1;
    if (t >= entry.lastRequestedAt) {
      entry.lastRequestedAt = t;
      entry.name = r.merchantName;
      entry.phone = r.merchantPhone;
      entry.lastDeliveryAt = r.delivered_at ?? r.requested_at;
      entry.lastStatus = r.status;
    }
  }

  return [...byMerchant.values()]
    .sort((a, b) => b.deliveryCount - a.deliveryCount)
    .map((e) => ({
      id: e.id,
      name: e.name,
      phone: e.phone,
      deliveryCount: e.deliveryCount,
      lastDeliveryAt: e.lastDeliveryAt,
      lastStatus: e.lastStatus,
    }));
}

/**
 * Demandes de livraison en attente d'une action du gestionnaire
 * (statut `pending_company_confirm`). Triées de la plus ancienne à la plus
 * récente — la plus pressée (compte à rebours le plus court) remonte.
 */
export function toDeliveryRequests(rows: DeliveryRow[]): DeliveryRequest[] {
  return rows
    .filter((r) => r.status === "pending_company_confirm")
    .map((r) => ({
      id: r.id,
      orderRef: r.orderRef,
      merchantName: r.merchantName,
      recipientName: r.recipientName,
      recipientPhone: r.recipientPhone,
      fee: r.computed_fee ?? 0,
      distanceKm: r.distance_km,
      requestedAt: r.requested_at,
      confirmDeadline: r.confirm_deadline,
      needsCourier: !r.delivery_employee_id,
    }))
    .sort((a, b) => new Date(a.requestedAt).getTime() - new Date(b.requestedAt).getTime());
}

/* ─────────────────────────────────────────────────────────────
   Loaders serveur (bornés à companyId) — base réelle uniquement
   ───────────────────────────────────────────────────────────── */

/** Forme brute d'une livraison jointe (order → merchant) renvoyée par PostgREST. */
type RawDelivery = {
  id: string;
  status: DeliveryStatus;
  computed_fee: number | null;
  distance_km: number | null;
  delivery_employee_id: string | null;
  requested_at: string;
  confirm_deadline: string | null;
  delivered_at: string | null;
  order?: unknown;
};

/** PostgREST renvoie les jointures en tableau ; on normalise défensivement. */
function first<T>(value: unknown): T | null {
  if (Array.isArray(value)) return (value[0] as T) ?? null;
  return (value as T) ?? null;
}

function toDeliveryRow(d: RawDelivery): DeliveryRow {
  const order = first<{
    id?: string;
    recipient_name?: string | null;
    recipient_phone?: string | null;
    merchant_id?: string | null;
    merchant?: unknown;
  }>(d.order);
  const merchant = first<{ id?: string; name?: string | null; contact?: string | null }>(order?.merchant);

  return {
    id: d.id,
    status: d.status,
    computed_fee: d.computed_fee ?? null,
    distance_km: d.distance_km ?? null,
    delivery_employee_id: d.delivery_employee_id ?? null,
    requested_at: d.requested_at,
    confirm_deadline: d.confirm_deadline ?? null,
    delivered_at: d.delivered_at ?? null,
    orderRef: order?.id ?? "",
    recipientName: order?.recipient_name ?? "Destinataire",
    recipientPhone: order?.recipient_phone ?? "",
    merchantId: merchant?.id ?? order?.merchant_id ?? null,
    merchantName: merchant?.name ?? "Marchand",
    merchantPhone: merchant?.contact ?? null,
  };
}

/** Société du gestionnaire (nom lu depuis la base réelle). */
export async function getManagerCompany(companyId: string): Promise<{ id: string; name: string }> {
  const admin = createServiceClient();
  const { data, error } = await admin
    .from("delivery_companies")
    .select("id, name")
    .eq("id", companyId)
    .maybeSingle();
  if (error) throw friendlyDbError(error, "Société du gestionnaire");
  if (!data) throw new Error(`Société introuvable (${companyId}).`);
  return { id: companyId, name: data.name.trim() || "Sugu Express" };
}

/**
 * Paramètres self-service du gestionnaire. Lecture bornée à `companyId` :
 * aucune société tierce ne peut être lue, même avec un identifiant forgé.
 * L'email de connexion est lu côté Auth (compte partagé avec Biolink) et
 * reste en lecture seule dans l'interface.
 */
export async function getManagerSettings(
  companyId: string,
  userId: string
): Promise<ManagerSettings> {
  const admin = createServiceClient();
  const [companyRes, loginEmail] = await Promise.all([
    admin
      .from("delivery_companies")
      .select(
        "id, name, contact, manager_name, manager_phone, manager_email, status, approved_at, suspended_at, zones:company_service_zones(id)"
      )
      .eq("id", companyId)
      .maybeSingle(),
    getAuthEmail(admin, userId),
  ]);

  if (companyRes.error) throw friendlyDbError(companyRes.error, "Paramètres du gestionnaire");
  if (!companyRes.data) throw new Error(`Société introuvable (${companyId}).`);

  const row = companyRes.data as unknown as {
    name: string;
    contact: string | null;
    manager_name: string | null;
    manager_phone: string | null;
    manager_email: string | null;
    status: CompanyStatus;
    approved_at: string | null;
    suspended_at: string | null;
    zones?: { id: string }[] | null;
  };

  return {
    companyId,
    companyName: row.name.trim() || "Sugu Express",
    companyContact: row.contact ?? null,
    managerName: row.manager_name ?? null,
    managerPhone: row.manager_phone ?? null,
    managerEmail: row.manager_email ?? null,
    loginEmail,
    status: row.status,
    approvedAt: row.approved_at,
    suspendedAt: row.suspended_at,
    zoneCount: row.zones?.length ?? 0,
  };
}

/** Statuts d'une livraison vivante (mêmes valeurs que les gardes d'actions). */
const LIVE_DELIVERY_STATUSES: DeliveryStatus[] = ["assigned", "otp_pending_support", "incident"];

/** Flotte de la société. `select("*")` tolère une base non migrée (003). */
export async function getFleet(companyId: string): Promise<FleetMember[]> {
  const admin = createServiceClient();
  const { data, error } = await admin
    .from("delivery_employees")
    .select("*")
    .eq("company_id", companyId)
    .order("name", { ascending: true });
  if (error) throw friendlyDbError(error, "Flotte de la société");

  // Source de vérité de l'état « en mission » : les livraisons vivantes, pas
  // le drapeau `available` (qui peut rester faux après une clôture).
  const { data: live } = await admin
    .from("deliveries")
    .select("delivery_employee_id")
    .eq("delivery_company_id", companyId)
    .in("status", LIVE_DELIVERY_STATUSES);
  const onMissionIds = new Set(
    (live ?? []).map((d) => d.delivery_employee_id).filter((id): id is string => Boolean(id))
  );

  return (data ?? []).map((e) => {
    const row = e as Partial<Record<string, unknown>> & { id: string; name: string };
    return {
      id: row.id,
      name: row.name,
      phone: typeof row.contact === "string" ? row.contact : "",
      vehicle_type: toVehicleType(row.vehicle_type),
      available: row.available !== false,
      active: row.active !== false,
      onMission: onMissionIds.has(row.id),
      deliveries_completed: typeof row.deliveries_completed === "number" ? row.deliveries_completed : 0,
    };
  });
}

/**
 * Source unique de toutes les livraisons de la société (demandes, stats,
 * clients). Jointure deliveries → orders → merchants, bornée à la société.
 */
export async function getDeliveryRows(companyId: string): Promise<DeliveryRow[]> {
  const admin = createServiceClient();
  const { data, error } = await admin
    .from("deliveries")
    .select(
      "id, status, computed_fee, distance_km, delivery_employee_id, requested_at, confirm_deadline, delivered_at, order:orders(id, recipient_name, recipient_phone, merchant_id, merchant:merchants(id, name, contact))"
    )
    .eq("delivery_company_id", companyId)
    .order("requested_at", { ascending: false });
  if (error) throw friendlyDbError(error, "Livraisons de la société");
  return ((data ?? []) as unknown as RawDelivery[]).map(toDeliveryRow);
}

/** Commission plateforme par livraison (repli sûr si réglages indisponibles). */
async function safePlatformFee(): Promise<number> {
  try {
    const settings = await getPlatformSettings();
    return settings.platform_fee_per_delivery ?? DEFAULT_PLATFORM_FEE;
  } catch {
    return DEFAULT_PLATFORM_FEE;
  }
}

/** Statistiques agrégées pour une période donnée. */
export async function getManagerStats(companyId: string, period: StatsPeriod): Promise<ManagerStats> {
  const [rows, fleet, platformFee] = await Promise.all([
    getDeliveryRows(companyId),
    getFleet(companyId),
    safePlatformFee(),
  ]);
  return computeManagerStats(rows, fleet, platformFee, period);
}

/** Clients (marchands) de la société, dérivés de ses livraisons. */
export async function getManagerClients(companyId: string): Promise<ManagerClient[]> {
  const rows = await getDeliveryRows(companyId);
  return computeManagerClients(rows);
}

/* ──────────────────────────────────────────────
   Rapprochement espèces, notations, approbation (migration 005)
   ────────────────────────────────────────────── */

/** Espèces dues / rapprochées par coursier de la société (W-07, FR-14). */
export async function getReconciliations(companyId: string): Promise<ReconciliationRow[]> {
  const admin = createServiceClient();
  const { data, error } = await admin
    .from("cash_reconciliations")
    .select(
      "id, employee_id, delivery_id, expected_amount, received_amount, discrepancy_reason, status, employee:delivery_employees(name), delivery:deliveries(delivered_at, order:orders(id))"
    )
    .eq("company_id", companyId)
    .order("created_at", { ascending: false });
  if (error) throw friendlyDbError(error, "Rapprochements des espèces");

  return ((data ?? []) as unknown as Array<{
    id: string;
    employee_id: string;
    delivery_id: string | null;
    expected_amount: number | null;
    received_amount: number | null;
    discrepancy_reason: string | null;
    status: ReconciliationRow["status"];
    employee?: { name: string } | { name: string }[] | null;
    delivery?: { delivered_at: string | null; order?: { id: string } | { id: string }[] | null } | null;
  }>).map((r) => {
    const emp = first<{ name?: string }>(r.employee);
    const del = first<{ delivered_at?: string | null; order?: unknown }>(r.delivery);
    const order = first<{ id?: string }>(del?.order);
    return {
      id: r.id,
      employeeId: r.employee_id,
      employeeName: emp?.name ?? "Coursier",
      deliveryId: r.delivery_id,
      orderRef: order?.id ?? null,
      expectedAmount: Number(r.expected_amount ?? 0),
      receivedAmount: r.received_amount == null ? null : Number(r.received_amount),
      discrepancyReason: r.discrepancy_reason ?? null,
      status: r.status,
      deliveredAt: del?.delivered_at ?? null,
    };
  });
}

/** Notations moyennes par coursier de la société (FR-16). */
export async function getCourierRatings(companyId: string): Promise<CourierRating[]> {
  const admin = createServiceClient();
  const { data, error } = await admin
    .from("delivery_ratings")
    .select("rating, employee:delivery_employees(id, name, company_id)")
    .eq("employee.company_id", companyId);
  if (error) throw friendlyDbError(error, "Notations des coursiers");

  const acc = new Map<string, { name: string; total: number; n: number }>();
  ((data ?? []) as unknown as Array<{ rating: number; employee?: { id: string; name: string } | { id: string; name: string }[] }>).forEach(
    (row) => {
      const emp = first<{ id: string; name: string }>(row.employee);
      if (!emp) return;
      const cur = acc.get(emp.id) ?? { name: emp.name, total: 0, n: 0 };
      cur.total += row.rating;
      cur.n += 1;
      acc.set(emp.id, cur);
    }
  );

  return [...acc.entries()].map(([employeeId, v]) => ({
    employeeId,
    employeeName: v.name,
    average: v.n > 0 ? Math.round((v.total / v.n) * 10) / 10 : null,
    count: v.n,
  }));
}

/** État d'approbation et nombre de zones de couverture (W-01, FR-02/03). */
export async function getCompanyStanding(companyId: string): Promise<CompanyStanding> {
  const admin = createServiceClient();
  const { data, error } = await admin
    .from("delivery_companies")
    .select("status, approved_at, suspended_at, zones:company_service_zones(id)")
    .eq("id", companyId)
    .maybeSingle();
  if (error) throw friendlyDbError(error, "Statut de la société");
  if (!data) throw new Error(`Société introuvable (${companyId}).`);
  const row = data as unknown as {
    status: CompanyStanding["status"];
    approved_at: string | null;
    suspended_at: string | null;
    zones?: { id: string }[];
  };
  return {
    status: row.status,
    approvedAt: row.approved_at,
    suspendedAt: row.suspended_at,
    zoneCount: row.zones?.length ?? 0,
  };
}

/**
 * Incidents signalés sur les livraisons de la société (FR-15) : motif, auteur,
 * retour marchand et état du paiement. Borné à `delivery_company_id` : une
 * société ne voit jamais un incident d'une autre. Table/vue absente (migration
 * 005 non appliquée) → liste vide, jamais d'exception d'écran.
 */
export async function getCompanyIncidents(companyId: string): Promise<ManagerIncident[]> {
  const admin = createServiceClient();
  const { data, error } = await admin
    .from("delivery_incidents")
    .select(
      "id, delivery_id, type, status, note, created_at, returned_at, employee:delivery_employees(name), delivery:deliveries(id, status, payment_release_state, delivery_company_id, order:orders(id))"
    )
    .eq("delivery.delivery_company_id", companyId)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) return [];

  return ((data ?? []) as unknown as Array<{
    id: string;
    delivery_id: string;
    type: ManagerIncident["incidentType"];
    status: ManagerIncident["incidentStatus"];
    note: string | null;
    created_at: string;
    returned_at: string | null;
    employee?: { name: string } | { name: string }[] | null;
    delivery?: {
      id: string;
      status: ManagerIncident["deliveryStatus"];
      payment_release_state?: ManagerIncident["paymentReleaseState"] | null;
      order?: { id: string } | { id: string }[] | null;
    } | null;
  }>).map((row) => {
    const employee = first<{ name?: string }>(row.employee);
    const order = first<{ id?: string }>(row.delivery?.order);
    return {
      id: row.id,
      deliveryId: row.delivery_id,
      orderRef: `#SU-${shortId(order?.id ?? row.delivery_id)}`,
      courierName: employee?.name ?? "Coursier",
      incidentType: row.type ?? "autre",
      incidentStatus: row.status ?? "open",
      note: row.note,
      createdAt: row.created_at,
      returnedAt: row.returned_at,
      deliveryStatus: row.delivery?.status ?? "assigned",
      paymentReleaseState: row.delivery?.payment_release_state ?? "held",
    } satisfies ManagerIncident;
  });
}
