/**
 * lib/sugu/queries.ts
 * Lectures serveur (service-role), cohérent avec le modèle Biolink où les
 * lectures agrégées passent par le client service-role. La RLS protège
 * l'accès direct ; ici on est côté serveur de confiance.
 */
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service-client";
import { priceRequest, type PricedRequest } from "@/lib/sugu/rules";
import type {
  Account,
  Delivery,
  DeliveryCompany,
  DeliveryEmployee,
  Merchant,
  PlatformSettings,
  SuguOrder,
  ExpressConversation,
  ExpressMessage,
} from "@/types/sugu";

/** Erreur actionnable quand le schéma app_sugu n'existe pas encore. */
const MIGRATION_HINT =
  "Base de données Sugu Express non initialisée : exécutez `supabase/migrations/001_app_sugu.sql` puis `supabase/migrations/002_biolink_notification_enum.sql` dans l'éditeur SQL Supabase du projet partagé, puis rechargez cette page.";

/** Erreur actionnable quand le schéma existe mais n'est pas exposé par l'API. */
const RELOAD_HINT =
  "Le schéma existe mais l'API Supabase ne l'expose pas encore : ré-exécutez la section 15 de `supabase/migrations/001_app_sugu.sql` (exposition pgrst.db_schemas + NOTIFY) dans l'éditeur SQL Supabase, puis rechargez cette page.";

function isMissingSchema(error: { code?: string; message?: string } | null): boolean {
  const code = error?.code ?? "";
  const msg = error?.message ?? "";
  return code === "42P01" || code === "PGRST205" || /schema cache|does not exist/i.test(msg);
}

function friendly(error: { code?: string; message?: string } | null, ctx: string): Error {
  if (/invalid schema/i.test(error?.message ?? "")) return new Error(RELOAD_HINT);
  if (isMissingSchema(error)) return new Error(MIGRATION_HINT);
  return new Error(`${ctx} : ${error?.message || error?.code || "erreur inconnue"}`);
}

/** Erreur actionnable partagée (réutilisée par les modules manager/employee). */
export function friendlyDbError(
  error: { code?: string; message?: string } | null,
  ctx: string
): Error {
  return friendly(error, ctx);
}

/**
 * Normalise N'IMPORTE QUELLE valeur jetée en `Error` sérialisable.
 *
 * Indispensable à la frontière serveur de React : jeter l'objet brut renvoyé
 * par PostgREST (`{ code, details, hint, message }` — un objet plat, pas une
 * instance d'`Error`) fait planter le rendu côté client avec
 * « Runtime Error — Server { code, details, hint, message } ». On convertit
 * donc systématiquement en `Error`, qui est la seule forme que Next sait
 * transporter proprement jusqu'à `app/error.tsx`.
 */
export function asFriendlyError(error: unknown, ctx: string): Error {
  if (error instanceof Error) return error;
  return friendly(error as { code?: string; message?: string } | null, ctx);
}

// ---------------------------------------------------------------------------
// Session / persona
// ---------------------------------------------------------------------------
export async function getCurrentAccount(): Promise<{ userId: string; account: Account | null }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { userId: "", account: null };

  const admin = createServiceClient();
  const { data, error } = await admin.from("accounts").select("*").eq("id", user.id).maybeSingle();
  if (error) throw friendly(error, "Lecture du compte Sugu");
  return { userId: user.id, account: (data as Account | null) ?? null };
}

export async function getPlatformSettings(): Promise<PlatformSettings> {
  const admin = createServiceClient();
  const { data, error } = await admin.from("platform_settings").select("*").eq("id", 1).single();
  if (isMissingSchema(error)) throw friendly(error, "Réglages plateforme");
  return {
    confirm_window_minutes: data?.confirm_window_minutes ?? 5,
    platform_fee_per_delivery: data?.platform_fee_per_delivery ?? 100,
    offer_window_minutes: data?.offer_window_minutes ?? 2,
    max_distance_km: Number(data?.max_distance_km ?? 17.5),
  };
}

// ---------------------------------------------------------------------------
// Annuaire sociétés + employés (carte marchand, devis)
// ---------------------------------------------------------------------------
export async function getCompaniesWithEmployees(): Promise<DeliveryCompany[]> {
  const admin = createServiceClient();
  const { data, error } = await admin
    .from("delivery_companies")
    .select("*, employees:delivery_employees(*)")
    .order("name", { ascending: true });
  if (error) throw friendly(error, "Annuaire des sociétés");
  return (data ?? []) as unknown as DeliveryCompany[];
}

// ---------------------------------------------------------------------------
// Marchand : commandes synchronisées + devis
// ---------------------------------------------------------------------------
export async function getMerchantByStore(biolinkStoreId: string): Promise<Merchant | null> {
  const admin = createServiceClient();
  const { data, error } = await admin
    .from("merchants")
    .select("*")
    .eq("biolink_store_id", biolinkStoreId)
    .maybeSingle();
  if (error) throw friendly(error, "Boutique");
  return (data as Merchant | null) ?? null;
}

export async function getMerchantOrders(biolinkStoreId: string): Promise<SuguOrder[]> {
  const admin = createServiceClient();
  const merchant = await getMerchantByStore(biolinkStoreId);
  if (!merchant) return [];

  const { data, error } = await admin
    .from("orders")
    .select("*, delivery:deliveries(*)")
    .eq("merchant_id", merchant.id)
    .order("synced_at", { ascending: false });
  if (error) throw friendly(error, "Commandes du marchand");

  return ((data ?? []) as unknown as (SuguOrder & { delivery: Delivery[] })[]).map((o) => ({
    ...o,
    delivery: o.delivery?.[0] ?? null,
  }));
}

/**
 * Chiffrage d'une commande : prix client par palier de distance marchand →
 * client (BR-02, FR-05/06). Remplace l'ancien « devis par société » qui
 * contredisait le PRD (le prix ne dépend jamais de la proximité société).
 */
export async function priceOrder(orderId: string): Promise<PricedRequest> {
  const admin = createServiceClient();
  const { data: order, error } = await admin
    .from("orders")
    .select("*, merchant:merchants(lat, lng)")
    .eq("id", orderId)
    .maybeSingle();
  if (error) {
    if (isMissingSchema(error)) throw friendly(error, "Chiffrage");
    return { eligible: false, distanceKm: null, fee: null, tier: null, reason: "client_coords_missing" };
  }
  if (!order) {
    return { eligible: false, distanceKm: null, fee: null, tier: null, reason: "client_coords_missing" };
  }
  const merchant = Array.isArray(order.merchant) ? order.merchant[0] : order.merchant;
  return priceRequest(
    { lat: merchant?.lat ?? null, lng: merchant?.lng ?? null },
    { lat: order.lat ?? null, lng: order.lng ?? null }
  );
}

// ---------------------------------------------------------------------------
// Livraisons (partagé)
// ---------------------------------------------------------------------------
export async function getDeliveryFull(deliveryId: string): Promise<Delivery | null> {
  const admin = createServiceClient();
  const { data, error } = await admin
    .from("deliveries")
    .select("*, order:orders(*), company:delivery_companies(*), employee:delivery_employees(*)")
    .eq("id", deliveryId)
    .maybeSingle();
  if (error) throw friendly(error, "Livraison");
  if (!data) return null;
  const { order, company, employee, ...rest } = data as unknown as Delivery & {
    order: SuguOrder[];
    company: DeliveryCompany | null;
    employee: DeliveryEmployee | null;
  };
  return { ...rest, order: (order as unknown as SuguOrder[])[0], company, employee };
}

export async function getCompanyDeliveries(companyId: string): Promise<Delivery[]> {
  const admin = createServiceClient();
  const { data, error } = await admin
    .from("deliveries")
    .select("*, order:orders(*, merchant:merchants(name)), employee:delivery_employees(*)")
    .eq("delivery_company_id", companyId)
    .order("requested_at", { ascending: false });
  if (error) throw friendly(error, "Livraisons de la société");
  return (data ?? []).map((d) => ({
    ...(d as unknown as Delivery),
    order: ((d as { order?: SuguOrder[] }).order ?? [])[0],
  })) as Delivery[];
}

export async function getEmployeeDeliveries(employeeId: string): Promise<Delivery[]> {
  const admin = createServiceClient();
  const { data, error } = await admin
    .from("deliveries")
    .select("*, order:orders(*, merchant:merchants(name)), company:delivery_companies(*)")
    .eq("delivery_employee_id", employeeId)
    .order("requested_at", { ascending: false });
  if (error) throw friendly(error, "Livraisons de l'employé");
  return (data ?? []).map((d) => ({
    ...(d as unknown as Delivery),
    order: ((d as { order?: SuguOrder[] }).order ?? [])[0],
  })) as Delivery[];
}

/** Clients (marchands) du livreur avec statistiques (nb livraisons, dernière). */
export async function getEmployeeClients(employeeId: string) {
  const admin = createServiceClient();
  const { data: deliveries, error: deliveriesError } = await admin
    .from("deliveries")
    .select("delivered_at, status, order:orders(merchant_id)")
    .eq("delivery_employee_id", employeeId);
  if (deliveriesError) throw friendly(deliveriesError, "Clients de l'employé");

  const stats = new Map<string, { count: number; lastAt: string | null }>();
  (deliveries ?? []).forEach((d) => {
    const o = (d as { order?: { merchant_id: string }[] }).order?.[0];
    if (!o) return;
    const s = stats.get(o.merchant_id) ?? { count: 0, lastAt: null };
    if (d.status === "delivered" || d.status === "closed") s.count += 1;
    if (d.delivered_at && (!s.lastAt || d.delivered_at > s.lastAt)) s.lastAt = d.delivered_at;
    stats.set(o.merchant_id, s);
  });

  const merchants = await getEmployeeMerchants(employeeId);
  return merchants.map((m) => ({
    merchant: m,
    count: stats.get(m.id)?.count ?? 0,
    lastAt: stats.get(m.id)?.lastAt ?? null,
  }));
}

// ---------------------------------------------------------------------------
// Société : employés, facturation mensuelle
// ---------------------------------------------------------------------------
export async function getCompany(companyId: string): Promise<DeliveryCompany | null> {
  const admin = createServiceClient();
  const { data, error } = await admin
    .from("delivery_companies")
    .select("*, employees:delivery_employees(*)")
    .eq("id", companyId)
    .maybeSingle();
  if (error) throw friendly(error, "Société de livraison");
  return (data as unknown as DeliveryCompany | null) ?? null;
}

/** Cumul du mois courant : nombre de livraisons livrées × frais plateforme. */
export async function getMonthlyInvoice(companyId: string) {
  const admin = createServiceClient();
  const settings = await getPlatformSettings();
  const start = new Date();
  start.setDate(1);
  start.setHours(0, 0, 0, 0);

  const { count, error } = await admin
    .from("deliveries")
    .select("id", { count: "exact", head: true })
    .eq("delivery_company_id", companyId)
    .eq("status", "delivered")
    .gte("delivered_at", start.toISOString());
  if (error) throw friendly(error, "Facture mensuelle");

  const deliveredCount = count ?? 0;
  return {
    deliveredCount,
    perDelivery: settings.platform_fee_per_delivery,
    total: deliveredCount * settings.platform_fee_per_delivery,
    monthLabel: start,
  };
}

// ---------------------------------------------------------------------------
// Organisation : vue transversale
// ---------------------------------------------------------------------------
export async function getOrgOverview() {
  const admin = createServiceClient();
  const settings = await getPlatformSettings();

  const { data: companies, error: companiesError } = await admin
    .from("delivery_companies")
    .select("*")
    .order("name", { ascending: true });
  if (companiesError) throw friendly(companiesError, "Vue organisation");

  const { data: deliveries, error: deliveriesError } = await admin
    .from("deliveries")
    .select("status, delivery_company_id, computed_fee")
    .in("status", ["requested", "pending_company_confirm", "assigned", "delivered"]);
  if (deliveriesError) throw friendly(deliveriesError, "Vue organisation");

  const list = (companies ?? []).map((c) => {
    const own = (deliveries ?? []).filter((d) => d.delivery_company_id === c.id);
    return {
      company: c as DeliveryCompany,
      active: own.filter((d) => d.status !== "delivered").length,
      delivered: own.filter((d) => d.status === "delivered").length,
      volume: own.reduce((s, d) => s + (d.computed_fee ?? 0), 0),
    };
  });

  return { settings, rows: list };
}

// ---------------------------------------------------------------------------
// Chat marchand ↔ employé
// ---------------------------------------------------------------------------
/** Profil livreur : employé + société liée. */
export async function getEmployeeProfile(employeeId: string) {
  const admin = createServiceClient();
  const { data, error } = await admin
    .from("delivery_employees")
    .select("*, company:delivery_companies(*)")
    .eq("id", employeeId)
    .maybeSingle();
  if (error) throw friendly(error, "Profil de l'employé");
  const row = data as unknown as
    | (DeliveryEmployee & { company?: DeliveryCompany[] | DeliveryCompany })
    | null;
  if (!row) return null;
  const company = Array.isArray(row.company) ? row.company[0] : row.company;
  return {
    employee: { id: row.id, name: row.name, contact: row.contact } as DeliveryEmployee,
    company: company ?? null,
  };
}

export async function getOrCreateConversation(
  merchantId: string,
  employeeId: string,
  deliveryId: string | null = null
): Promise<ExpressConversation> {
  const admin = createServiceClient();
  const { data: existing } = await admin
    .from("express_conversations")
    .select("*")
    .eq("merchant_id", merchantId)
    .eq("employee_id", employeeId)
    .limit(1)
    .maybeSingle();
  if (existing) return existing as ExpressConversation;

  const { data, error } = await admin
    .from("express_conversations")
    .insert({ merchant_id: merchantId, employee_id: employeeId, delivery_id: deliveryId })
    .select()
    .single();
  if (error) throw friendly(error, "Conversation");
  return data as ExpressConversation;
}

export async function getMessages(conversationId: string): Promise<ExpressMessage[]> {
  const admin = createServiceClient();
  const { data, error } = await admin
    .from("express_messages")
    .select("*")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: true });
  if (error) throw friendly(error, "Messages");
  return (data ?? []) as ExpressMessage[];
}

/** Conversation + livraison liée (contexte de chat, UI v3). */
export async function getConversationWithContext(conversationId: string) {
  const admin = createServiceClient();
  const { data, error } = await admin
    .from("express_conversations")
    .select("*, employee:delivery_employees(*), delivery:deliveries(*, order:orders(*))")
    .eq("id", conversationId)
    .maybeSingle();
  if (error) throw friendly(error, "Conversation");
  return data as ExpressConversation & {
    employee?: DeliveryEmployee | null;
    delivery?: (Delivery & { order?: SuguOrder[] }) | null;
  } | null;
}

export async function getConversationsForMerchant(merchantId: string) {
  const admin = createServiceClient();
  const { data, error } = await admin
    .from("express_conversations")
    .select("*, employee:delivery_employees(*)")
    .eq("merchant_id", merchantId)
    .order("created_at", { ascending: false });
  if (error) throw friendly(error, "Conversations marchand");
  return (data ?? []) as unknown as ExpressConversation[];
}

export async function getConversationsForEmployee(employeeId: string) {
  const admin = createServiceClient();
  const { data, error } = await admin
    .from("express_conversations")
    .select("*, merchant:merchants(*)")
    .eq("employee_id", employeeId)
    .order("created_at", { ascending: false });
  if (error) throw friendly(error, "Conversations employé");
  return (data ?? []) as unknown as ExpressConversation[];
}

// ---------------------------------------------------------------------------
// Employé : carte des marchands (clients) les plus fréquents.
// Le GPS d'une boutique Biolink n'existe pas dans app_biolink : à défaut de
// coordonnées renseignées sur le merchant, on utilise le centroïde des points
// de livraison de ce marchand comme position représentative (hypothèse v1).
// ---------------------------------------------------------------------------
export async function getEmployeeMerchants(employeeId: string): Promise<Merchant[]> {
  const admin = createServiceClient();
  const { data: deliveries, error: deliveriesError } = await admin
    .from("deliveries")
    .select("order:orders(merchant_id, lat, lng)")
    .eq("delivery_employee_id", employeeId);
  if (deliveriesError) throw friendly(deliveriesError, "Marchands de l'employé");

  const byMerchant = new Map<string, { lat: number[]; lng: number[] }>();
  (deliveries ?? []).forEach((d) => {
    const o = (d as { order?: { merchant_id: string; lat: number | null; lng: number | null }[] }).order?.[0];
    if (!o) return;
    const entry = byMerchant.get(o.merchant_id) ?? { lat: [], lng: [] };
    if (o.lat != null && o.lng != null) {
      entry.lat.push(o.lat);
      entry.lng.push(o.lng);
    }
    byMerchant.set(o.merchant_id, entry);
  });
  if (byMerchant.size === 0) return [];

  const { data, error } = await admin.from("merchants").select("*").in("id", [...byMerchant.keys()]);
  if (error) throw friendly(error, "Marchands de l'employé");
  return ((data ?? []) as Merchant[]).map((m) => {
    if (m.lat != null && m.lng != null) return m;
    const pts = byMerchant.get(m.id);
    if (pts && pts.lat.length > 0) {
      const avg = (arr: number[]) => arr.reduce((s, v) => s + v, 0) / arr.length;
      return { ...m, lat: avg(pts.lat), lng: avg(pts.lng) };
    }
    return m;
  });
}
