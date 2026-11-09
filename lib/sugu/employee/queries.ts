/**
 * lib/sugu/employee/queries.ts
 * Couche d'adaptation données de l'espace livreur (PWA) Sugu Express.
 *
 * Deux niveaux :
 *  1. Des fonctions PURES (missionStepOf, toMission, computeEmployeeStats, …) —
 *     aucune dépendance réseau, elles transforment des lignes brutes en types
 *     « vue ». L'étape de mission est TOUJOURS dérivée des horodatages, jamais
 *     stockée : chaque point d'étape reste un timestamp auditable.
 *  2. Des loaders serveur bornés à `employeeId` qui lisent via le client
 *     service-role et se rabattent sur le jeu de démo (withDemoValue)
 *     UNIQUEMENT quand la lecture échoue — un résultat réel vide reste vide
 *     (jamais de fausse mission affichée à un coursier).
 *
 * Propriété de sécurité : CHAQUE lecture réelle est filtrée par
 * `delivery_employee_id` / `employee_id`. Le garde `requireEmployee()`
 * (guard.ts) garantit en amont que seul le coursier concerné atteint ces
 * loaders. Confidentialité : le téléphone du destinataire n'est exposé que
 * pour une mission encore attribuée (status `assigned`).
 *
 * Les composants CLIENTS n'importent jamais ce module (il touche au service
 * role) : ils reçoivent des types « vue » sérialisables depuis les pages et
 * appellent les actions de `actions.ts`.
 */
import { createServiceClient } from "@/lib/supabase/service-client";
import { asFriendlyError, friendlyDbError } from "@/lib/sugu/queries";
import { formatTime, shortId, toVehicleType } from "@/lib/sugu/format";
import { buildCodPaymentUrl, codLinkStage } from "@/lib/sugu/employee/cod-link";
import type { DeliveryStatus, IncidentType, PaymentReleaseState } from "@/lib/supabase/types";
import {
  DEMO_ACTIVE_MISSION,
  DEMO_CLIENTS,
  DEMO_CONVERSATIONS,
  DEMO_PROFILE,
  DEMO_RECENT,
  DEMO_STATS,
  DEMO_THREADS,
  DEMO_UPCOMING,
  withDemoValue,
} from "./mock";
import type {
  ClientContact,
  ConversationSummary,
  EmployeeProfile,
  EmployeeStats,
  Mission,
  MissionStep,
  MissionSummary,
  ThreadItem,
  ThreadView,
} from "./types";

/* ─────────────────────────────────────────────────────────────
   Calculs purs (partagés données réelles / démo)
   ───────────────────────────────────────────────────────────── */

/** Étape courante, dérivée des horodatages + du statut (migrations 004/005). */
export function missionStepOf(d: {
  status: DeliveryStatus;
  route_to_pickup_at: string | null;
  picked_up_at: string | null;
  route_to_client_at: string | null;
  delivered_at: string | null;
}): MissionStep {
  // Issues non terminales exigeant le Support Sugu (W-06, BR-13).
  if (d.status === "returned") return "returned";
  if (d.status === "cancelled") return "cancelled";
  if (d.status === "otp_pending_support" || d.status === "incident" || d.status === "no_capacity") {
    return "blocked";
  }
  if (d.status === "delivered" || d.status === "closed" || d.delivered_at) return "delivered";
  if (d.route_to_client_at) return "to_client";
  if (d.picked_up_at) return "picked_up";
  if (d.route_to_pickup_at) return "to_pickup";
  return "assigned";
}

/**
 * Statuts « vivants » pour le coursier : la mission n'est pas encore aboutie et
 * lui reste visible (y compris lorsqu'elle est escaladée au Support). Les
 * statuts terminaux restent dans l'historique.
 */
const LIVE_STATUSES: ReadonlySet<DeliveryStatus> = new Set<DeliveryStatus>([
  "assigned",
  "otp_pending_support",
  "incident",
]);

/** Rang de progression (sert à choisir LA mission active parmi les attribuées). */
function stepRank(step: MissionStep): number {
  switch (step) {
    case "blocked":
      return 5;
    case "to_client":
      return 4;
    case "picked_up":
      return 3;
    case "to_pickup":
      return 2;
    case "assigned":
      return 1;
    case "delivered":
      return 0;
    case "returned":
      return -1;
    case "cancelled":
      return -1;
  }
}

/** Prénom du destinataire (politique de confidentialité de l'espace livreur). */
export function firstNameOf(fullName: string | null | undefined): string {
  const first = (fullName ?? "").trim().split(/\s+/)[0];
  return first || "Client";
}

/** « Mariam Ouédraogo » → « Mariam O. » (jamais l'identité complète en liste). */
export function displayNameOf(fullName: string | null | undefined): string {
  const parts = (fullName ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "Client";
  const initial = parts[1]?.charAt(0).toUpperCase();
  return initial ? `${parts[0]} ${initial}.` : parts[0];
}

const time = (iso: string | null): number => (iso ? new Date(iso).getTime() : 0);

/* ─────────────────────────────────────────────────────────────
   Mappage ligne brute → types « vue »
   ───────────────────────────────────────────────────────────── */

/** Forme brute d'une livraison jointe (order → merchant) renvoyée par PostgREST. */
type RawDelivery = {
  id: string;
  status: DeliveryStatus;
  computed_fee: number | null;
  distance_km: number | null;
  confirmed_at: string | null;
  delivered_at: string | null;
  route_to_pickup_at?: string | null;
  picked_up_at?: string | null;
  route_to_client_at?: string | null;
  /* OTP + libération du paiement produit (migration 005, BR-09/10). */
  otp_verified_at?: string | null;
  otp_attempts?: number | null;
  otp_locked_until?: string | null;
  payment_release_state?: PaymentReleaseState | null;
  cash_collected?: boolean | null;
  merchant_cash_amount?: number | null;
  merchant_cash_collected?: boolean | null;
  merchant_cash_remitted_at?: string | null;
  returned_at?: string | null;
  order?: unknown;
};

type RawOrder = {
  id?: string;
  biolink_order_id?: string | null;
  recipient_name?: string | null;
  recipient_phone?: string | null;
  lat?: number | null;
  lng?: number | null;
  payment_method?: string | null;
  payment_status?: string | null;
  payment_reference?: string | null;
  product_total?: number | null;
  delivery_cash?: number | null;
  merchant?: unknown;
};

type RawMerchant = {
  id?: string;
  name?: string | null;
  contact?: string | null;
  lat?: number | null;
  lng?: number | null;
};

/** PostgREST renvoie les jointures en tableau ; on normalise défensivement. */
function first<T>(value: unknown): T | null {
  if (Array.isArray(value)) return (value[0] as T) ?? null;
  return (value as T) ?? null;
}

const DELIVERY_SELECT =
  "id, status, computed_fee, distance_km, confirmed_at, delivered_at, route_to_pickup_at, picked_up_at, route_to_client_at, otp_verified_at, otp_attempts, otp_locked_until, payment_release_state, cash_collected, merchant_cash_amount, merchant_cash_collected, merchant_cash_remitted_at, returned_at, order:orders(id, biolink_order_id, recipient_name, recipient_phone, lat, lng, payment_method, payment_status, payment_reference, product_total, delivery_cash, merchant:merchants(id, name, contact, lat, lng))";

function toMission(d: RawDelivery, openIncidentType: IncidentType | null): Mission {
  const order = first<RawOrder>(d.order);
  const merchant = first<RawMerchant>(order?.merchant);
  const isCod =
    order?.payment_method === "cash_on_delivery" ||
    order?.payment_status === "cash_on_delivery" ||
    order?.payment_status === "cash_on_delivery_paid_online";
  const paymentReference = order?.payment_reference ?? null;
  const isCashRemitted = Boolean(paymentReference?.startsWith("CASH-REMITTED-"));
  const isCodPaidOnline =
    order?.payment_status === "cash_on_delivery_paid_online" ||
    (Boolean(paymentReference) && !isCashRemitted);
  const productTotal = Number(order?.product_total ?? 0);
  const merchantCashAmount = Number(d.merchant_cash_amount ?? productTotal);
  const step = missionStepOf({
    status: d.status,
    route_to_pickup_at: d.route_to_pickup_at ?? null,
    picked_up_at: d.picked_up_at ?? null,
    route_to_client_at: d.route_to_client_at ?? null,
    delivered_at: d.delivered_at ?? null,
  });
  // Lien de paiement COD : il « arrive » avec la mission dès qu'elle est
  // attribuée, jusqu'au règlement des produits (cod-link.ts).
  const codPaymentStage = codLinkStage({
    step,
    isCod,
    paymentReference,
  });
  const codPaymentUrl = codPaymentStage
    ? buildCodPaymentUrl(order?.biolink_order_id, {
        baseUrl: process.env.BIOLINK_APP_URL,
        production: process.env.NODE_ENV === "production",
      })
    : null;

  return {
    id: d.id,
    orderRef: `#SU-${shortId(order?.id ?? d.id)}`,
    status: d.status,
    step,
    fee: d.computed_fee ?? null,
    distanceKm: d.distance_km ?? null,
    merchantName: merchant?.name ?? "Marchand",
    merchantPhone: merchant?.contact ?? null,
    merchantLat: merchant?.lat ?? null,
    merchantLng: merchant?.lng ?? null,
    recipientFirstName: firstNameOf(order?.recipient_name),
    recipientPhone: order?.recipient_phone ?? null,
    dropLat: order?.lat ?? null,
    dropLng: order?.lng ?? null,
    assignedAt: d.confirmed_at ?? null,
    hasIncident: openIncidentType != null,
    openIncidentType,
    routeToPickupAt: d.route_to_pickup_at ?? null,
    pickedUpAt: d.picked_up_at ?? null,
    routeToClientAt: d.route_to_client_at ?? null,
    deliveredAt: d.delivered_at ?? null,
    otpVerifiedAt: d.otp_verified_at ?? null,
    otpAttempts: d.otp_attempts ?? 0,
    otpLockedUntil: d.otp_locked_until ?? null,
    paymentReleaseState: d.payment_release_state ?? "held",
    cashCollected: d.cash_collected ?? false,
    merchantCashAmount,
    merchantCashCollected: d.merchant_cash_collected ?? false,
    merchantCashRemittedAt: d.merchant_cash_remitted_at ?? null,
    isCod,
    isCodPaidOnline,
    codPaymentLinkAvailable: codPaymentStage != null,
    codPaymentUrl,
    codPaymentStage,
    productTotal,
    returnedAt: d.returned_at ?? null,
  };
}

function toMissionSummary(m: Mission): MissionSummary {
  return {
    id: m.id,
    orderRef: m.orderRef,
    merchantName: m.merchantName,
    recipientFirstName: m.recipientFirstName,
    status: m.status,
    step: m.step,
    fee: m.fee,
    at: m.deliveredAt ?? m.assignedAt,
  };
}

/* ─────────────────────────────────────────────────────────────
   Loader partagé : livraisons du coursier (jointes)
   ───────────────────────────────────────────────────────────── */
async function fetchEmployeeDeliveries(employeeId: string): Promise<RawDelivery[]> {
  const admin = createServiceClient();
  const { data, error } = await admin
    .from("deliveries")
    .select(DELIVERY_SELECT)
    .eq("delivery_employee_id", employeeId)
    .in("status", ["assigned", "delivered", "closed", "otp_pending_support", "incident", "returned"])
    .order("confirmed_at", { ascending: false })
    .limit(60);
  if (error) throw friendlyDbError(error, "Livraisons du coursier");
  return (data ?? []) as unknown as RawDelivery[];
}

/**
 * Incident ouvert par livraison (le plus récent compte). Sert à la fois à la
 * pastille d'incident et au libellé du motif côté coursier. Table absente
 * (migration 004/005 non appliquée) → aucune exception, aucune pastille.
 */
async function fetchOpenIncidentTypes(deliveryIds: string[]): Promise<Map<string, IncidentType>> {
  const map = new Map<string, IncidentType>();
  if (deliveryIds.length === 0) return map;
  const admin = createServiceClient();
  const { data, error } = await admin
    .from("delivery_incidents")
    .select("delivery_id, type")
    .in("delivery_id", deliveryIds)
    .is("resolved_at", null)
    .order("created_at", { ascending: false });
  if (error) return map;
  (data ?? []).forEach((row) => {
    if (!map.has(row.delivery_id)) map.set(row.delivery_id, (row.type ?? "autre") as IncidentType);
  });
  return map;
}

/* ─────────────────────────────────────────────────────────────
   Page Missions : mission active + file d'attente + historique
   ───────────────────────────────────────────────────────────── */
export interface MissionsView {
  active: Mission | null;
  upcoming: Mission[];
  recent: MissionSummary[];
}

export async function getMissionsView(employeeId: string): Promise<MissionsView> {
  return withDemoValue(
    async () => {
      const rows = await fetchEmployeeDeliveries(employeeId);
      const incidentTypes = await fetchOpenIncidentTypes(
        rows.filter((r) => LIVE_STATUSES.has(r.status)).map((r) => r.id)
      );
      const missions = rows.map((r) => toMission(r, incidentTypes.get(r.id) ?? null));

      // La mission active = la plus avancée parmi les missions vivantes (puis
      // la plus anciennement affectée). Les missions escaladées au Support
      // restent visibles ici : le coursier comprend pourquoi il est bloqué.
      const live = missions
        .filter((m) => LIVE_STATUSES.has(m.status))
        .sort((a, b) => stepRank(b.step) - stepRank(a.step) || time(a.assignedAt) - time(b.assignedAt));

      const recent = missions
        .filter((m) => !LIVE_STATUSES.has(m.status))
        .sort((a, b) => time(b.deliveredAt ?? b.returnedAt ?? null) - time(a.deliveredAt ?? a.returnedAt ?? null))
        .slice(0, 5)
        .map(toMissionSummary);

      return { active: live[0] ?? null, upcoming: live.slice(1), recent };
    },
    { active: DEMO_ACTIVE_MISSION, upcoming: DEMO_UPCOMING, recent: DEMO_RECENT }
  );
}

/* ─────────────────────────────────────────────────────────────
   Page Clients : destinataires liés aux livraisons du coursier
   ───────────────────────────────────────────────────────────── */
export async function getClientsView(employeeId: string): Promise<ClientContact[]> {
  return withDemoValue(async () => {
    const rows = await fetchEmployeeDeliveries(employeeId);
    const missions = rows.map((r) => toMission(r, null));

    const groups = new Map<string, ClientContact>();
    const recency = new Map<string, number>();

    for (const m of missions) {
      const key = (m.recipientPhone ?? "").replace(/\D/g, "") || m.recipientFirstName.toLowerCase();
      const at = m.deliveredAt ?? m.assignedAt;
      const t = time(at);
      const isAssigned = m.status === "assigned";
      let entry = groups.get(key);
      if (!entry) {
        entry = {
          key,
          displayName: m.recipientFirstName,
          deliveryCount: 0,
          lastStatus: null,
          lastAt: null,
          lastOrderRef: null,
          merchantName: null,
          active: false,
          activeDeliveryId: null,
          phone: null,
        };
        groups.set(key, entry);
        recency.set(key, -Infinity);
      }
      entry.deliveryCount += 1;
      // Confidentialité : le téléphone n'est exposé que pour une mission
      // encore attribuée ; jamais pour une mission clôturée.
      if (isAssigned) {
        entry.active = true;
        entry.activeDeliveryId = m.id;
        entry.phone = m.recipientPhone;
        entry.lastStatus = m.status;
        entry.lastOrderRef = m.orderRef;
        entry.merchantName = m.merchantName;
      }
      if (t >= (recency.get(key) ?? -Infinity)) {
        recency.set(key, t);
        if (!isAssigned) {
          entry.lastStatus = m.status;
          entry.lastOrderRef = m.orderRef;
          entry.merchantName = m.merchantName;
        }
        entry.lastAt = at;
      }
    }

    return [...groups.values()].sort(
      (a, b) =>
        Number(b.active) - Number(a.active) || (recency.get(b.key) ?? 0) - (recency.get(a.key) ?? 0)
    );
  }, DEMO_CLIENTS);
}

/* ─────────────────────────────────────────────────────────────
   Page Messages : fils scopés par livraison (marchand / client)
   ───────────────────────────────────────────────────────────── */
type RawConversation = {
  id: string;
  kind?: string | null;
  delivery_id: string | null;
  created_at: string;
  merchant?: unknown;
  delivery?: unknown;
};

/**
 * Le coursier n'a qu'un fil par mission : celui de la BOUTIQUE (migration 007).
 * Le titre est donc toujours le nom du marchand ; le téléphone aussi (appel
 * sortant vers le point de retrait). Le destinataire de la commande n'a pas de
 * fil : il se contacte depuis la carte de mission / la fiche client, par appel.
 */
function toConversationSummary(
  c: RawConversation,
  last: { content: string; created_at: string; sender_role: string } | null
): ConversationSummary {
  const merchant = first<RawMerchant>(c.merchant);
  const delivery = first<{ id: string; status: DeliveryStatus; order?: unknown }>(c.delivery);
  const order = first<RawOrder>(delivery?.order);
  const activeMission = delivery?.status === "assigned";

  return {
    id: c.id,
    kind: "merchant",
    title: merchant?.name ?? "Marchand",
    orderRef: delivery?.id ? `#SU-${shortId(order?.id ?? delivery.id)}` : null,
    deliveryId: delivery?.id ?? null,
    activeMission,
    missionStatus: delivery?.status ?? null,
    lastMessage: last?.content ?? null,
    lastMessageAt: last?.created_at ?? c.created_at,
    lastSenderRole: (last?.sender_role as ConversationSummary["lastSenderRole"]) ?? null,
    phone: merchant?.contact ?? null,
  };
}

export async function getConversationsView(employeeId: string): Promise<ConversationSummary[]> {
  return withDemoValue(async () => {
    const admin = createServiceClient();
    const { data, error } = await admin
      .from("express_conversations")
      .select(
        "id, kind, delivery_id, created_at, merchant:merchants(id, name, contact), delivery:deliveries(id, status, order:orders(id))"
      )
      .eq("employee_id", employeeId)
      .eq("kind", "merchant")
      .order("created_at", { ascending: false });
    if (error) throw friendlyDbError(error, "Conversations du coursier");

    const rows = (data ?? []) as unknown as RawConversation[];
    const ids = rows.map((r) => r.id);

    const lastByConv = new Map<string, { content: string; created_at: string; sender_role: string }>();
    if (ids.length > 0) {
      const { data: messages, error: messagesError } = await admin
        .from("express_messages")
        .select("conversation_id, content, created_at, sender_role")
        .in("conversation_id", ids)
        .order("created_at", { ascending: false });
      if (messagesError) throw friendlyDbError(messagesError, "Messages du coursier");
      (messages ?? []).forEach((m) => {
        if (!lastByConv.has(m.conversation_id)) {
          lastByConv.set(m.conversation_id, {
            content: m.content,
            created_at: m.created_at,
            sender_role: m.sender_role,
          });
        }
      });
    }

    return rows
      .map((c) => toConversationSummary(c, lastByConv.get(c.id) ?? null))
      .sort(
        (a, b) =>
          Number(b.activeMission) - Number(a.activeMission) || time(b.lastMessageAt) - time(a.lastMessageAt)
      );
  }, DEMO_CONVERSATIONS);
}

/** Lignes système reconstituées depuis les horodatages d'étape (audit chat). */
function systemItems(delivery: {
  picked_up_at?: string | null;
  delivered_at?: string | null;
}): ThreadItem[] {
  const items: ThreadItem[] = [];
  if (delivery.picked_up_at) {
    items.push({
      id: `sys-picked-${delivery.picked_up_at}`,
      kind: "system",
      mine: false,
      content: `Commande récupérée à ${formatTime(delivery.picked_up_at)}`,
      at: delivery.picked_up_at,
    });
  }
  if (delivery.delivered_at) {
    items.push({
      id: `sys-delivered-${delivery.delivered_at}`,
      kind: "system",
      mine: false,
      content: `Commande livrée à ${formatTime(delivery.delivered_at)}`,
      at: delivery.delivered_at,
    });
  }
  return items;
}

/**
 * Fil détaillé. Retourne `null` si la conversation n'appartient pas au
 * coursier (la page traduit en 404) — jamais de fuite inter-coursiers.
 */
export async function getThreadView(
  conversationId: string,
  employeeId: string
): Promise<ThreadView | null> {
  async function load(): Promise<ThreadView | null> {
    const admin = createServiceClient();
    const { data, error } = await admin
      .from("express_conversations")
      .select(
        "id, kind, delivery_id, created_at, merchant:merchants(id, name, contact), delivery:deliveries(id, status, picked_up_at, delivered_at, order:orders(id))"
      )
      .eq("id", conversationId)
      .eq("employee_id", employeeId)
      .eq("kind", "merchant")
      .maybeSingle();
    if (error) throw friendlyDbError(error, "Conversation");
    if (!data) return null;

    const raw = data as unknown as RawConversation;
    const delivery = first<{
      id: string;
      status: DeliveryStatus;
      picked_up_at?: string | null;
      delivered_at?: string | null;
      order?: unknown;
    }>(raw.delivery);

    const { data: messages, error: messagesError } = await admin
      .from("express_messages")
      .select("id, sender_role, content, created_at")
      .eq("conversation_id", conversationId)
      .order("created_at", { ascending: true });
    if (messagesError) throw friendlyDbError(messagesError, "Messages");

    const items: ThreadItem[] = [
      ...(messages ?? []).map((m) => ({
        id: m.id,
        kind: "message" as const,
        mine: m.sender_role === "employee",
        content: m.content,
        at: m.created_at,
      })),
      ...(delivery ? systemItems(delivery) : []),
    ].sort((a, b) => time(a.at) - time(b.at));

    // Fil marchand uniquement : l'appel est celui du point de retrait.
    const summary = toConversationSummary(raw, null);
    return { conversation: summary, items };
  }

  try {
    return await load();
  } catch (error) {
    // Repli démo uniquement si le backend est injoignable ET que le fil fait
    // partie du jeu de démonstration ; sinon l'erreur remonte (page d'erreur).
    const demoItems = DEMO_THREADS[conversationId];
    const demoSummary = DEMO_CONVERSATIONS.find((c) => c.id === conversationId);
    if (demoItems && demoSummary) return { conversation: demoSummary, items: demoItems };
    // Toujours une `Error` : un objet PostgREST brut jeté à travers la frontière
    // serveur produit un « Runtime Error — Server { code, details, hint, message } »
    // côté client au lieu de la page d'erreur de l'app.
    throw asFriendlyError(error, "Fil de conversation");
  }
}

/* ─────────────────────────────────────────────────────────────
   Identité légère (en-tête des pages Missions / Profil)
   ───────────────────────────────────────────────────────────── */
export async function getEmployeeIdentity(employeeId: string): Promise<EmployeeProfile> {
  return withDemoValue(async () => {
    const admin = createServiceClient();
    const { data: employee, error } = await admin
      .from("delivery_employees")
      .select("id, name, contact, vehicle_type, available, active, company:delivery_companies(name)")
      .eq("id", employeeId)
      .maybeSingle();
    if (error) throw friendlyDbError(error, "Profil du coursier");
    if (!employee) throw new Error("Profil du coursier introuvable.");

    const company = first<{ name?: string | null }>(employee.company);
    return {
      id: employee.id,
      name: employee.name,
      firstName: firstNameOf(employee.name),
      phone: employee.contact ?? null,
      vehicleType: toVehicleType(employee.vehicle_type),
      available: employee.available !== false,
      active: employee.active !== false,
      companyName: company?.name ?? "Sugu Express",
    };
  }, DEMO_PROFILE);
}

/* ─────────────────────────────────────────────────────────────
   Page Profil : identité + statistiques personnelles
   ───────────────────────────────────────────────────────────── */
export interface ProfileView {
  profile: EmployeeProfile;
  stats: EmployeeStats;
  recent: MissionSummary[];
}

function computeEmployeeStats(
  rows: Array<{ status: DeliveryStatus; confirmed_at: string | null; delivered_at: string | null }>,
  deliveriesCompleted: number
): EmployeeStats {
  const delivered = rows.filter((r) => r.status === "delivered" || r.status === "closed");
  const inProgress = rows.filter((r) => r.status === "assigned");

  const weekStart = new Date();
  const day = (weekStart.getDay() + 6) % 7; // lundi = 0
  weekStart.setDate(weekStart.getDate() - day);
  weekStart.setHours(0, 0, 0, 0);
  const weekStartMs = weekStart.getTime();

  const durations = delivered
    .filter((r) => r.confirmed_at && r.delivered_at)
    .map((r) => (time(r.delivered_at) - time(r.confirmed_at)) / 60_000)
    .filter((mins) => mins >= 0 && mins < 24 * 60);

  const attempted = delivered.length + inProgress.length;
  return {
    deliveredTotal: Math.max(deliveriesCompleted, delivered.length),
    deliveredThisWeek: delivered.filter((r) => time(r.delivered_at) >= weekStartMs).length,
    successRate: attempted > 0 ? Math.round((delivered.length / attempted) * 100) : null,
    avgMinutesPerRun:
      durations.length > 0
        ? Math.round(durations.reduce((sum, mins) => sum + mins, 0) / durations.length)
        : null,
    // Renseigné par `getProfileView` depuis `delivery_ratings` (FR-16).
    ratingAverage: null,
  };
}

/**
 * Note moyenne du coursier (FR-16) — `null` tant qu'aucune note n'existe.
 * Lecture bornée à `employeeId` ; l'échec (table absente) vaut « pas de note ».
 */
export async function getEmployeeRating(employeeId: string): Promise<number | null> {
  const admin = createServiceClient();
  const { data, error } = await admin
    .from("delivery_ratings")
    .select("rating")
    .eq("employee_id", employeeId);
  if (error) return null;
  const values = ((data ?? []) as Array<{ rating: number }>).map((r) => Number(r.rating));
  if (values.length === 0) return null;
  const average = values.reduce((sum, v) => sum + v, 0) / values.length;
  return Math.round(average * 10) / 10;
}

export async function getProfileView(employeeId: string): Promise<ProfileView> {
  return withDemoValue(async () => {
    const admin = createServiceClient();
    const { data: employee, error } = await admin
      .from("delivery_employees")
      .select("id, name, contact, vehicle_type, available, active, deliveries_completed, company:delivery_companies(name)")
      .eq("id", employeeId)
      .maybeSingle();
    if (error) throw friendlyDbError(error, "Profil du coursier");
    if (!employee) throw new Error("Profil du coursier introuvable.");

    const company = first<{ name?: string | null }>(employee.company);
    const rows = await fetchEmployeeDeliveries(employeeId);
    const missions = rows.map((r) => toMission(r, null));

    const [ratingAverage, recent] = await Promise.all([
      getEmployeeRating(employeeId),
      Promise.resolve(
        missions
          .filter((m) => !LIVE_STATUSES.has(m.status))
          .sort((a, b) => time(b.deliveredAt ?? b.returnedAt ?? null) - time(a.deliveredAt ?? a.returnedAt ?? null))
          .slice(0, 5)
          .map(toMissionSummary)
      ),
    ]);

    return {
      profile: {
        id: employee.id,
        name: employee.name,
        firstName: firstNameOf(employee.name),
        phone: employee.contact ?? null,
        vehicleType: toVehicleType(employee.vehicle_type),
        available: employee.available !== false,
        active: employee.active !== false,
        companyName: company?.name ?? "Sugu Express",
      },
      stats: { ...computeEmployeeStats(rows, employee.deliveries_completed ?? 0), ratingAverage },
      recent,
    };
  }, { profile: DEMO_PROFILE, stats: DEMO_STATS, recent: DEMO_RECENT });
}
