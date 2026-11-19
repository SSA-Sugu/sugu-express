/**
 * lib/sugu/support/queries.ts
 * Couche d'adaptation données de la surface Support Sugu.
 *
 * Lectures via le client service-role (comme les autres modules), après le
 * garde `requireSupport()`. La RLS (005 + 012) accorde en plus au Support une
 * lecture explicite des incidents, des offres, des rapprochements, des
 * notations et du journal (défense en profondeur). Aucune écriture ici :
 * tout passe par `actions.ts`.
 */
import { createServiceClient } from "@/lib/supabase/service-client";
import { friendlyDbError } from "@/lib/sugu/queries";
import { shortId } from "@/lib/sugu/format";
import { normalizePhone } from "@/lib/sugu/support/whatsapp";
import { getAuthEmail } from "@/lib/sugu/support/accounts";
import type {
  DeliveryStatus,
  IncidentStatus,
  IncidentType,
  PaymentReleaseState,
  ResolutionKind,
} from "@/lib/supabase/types";
import type {
  AuditEntry,
  DisputeEvent,
  SupportCompany,
  SupportIncident,
  SupportMember,
  SupportQueue,
  SupportSettings,
} from "./types";

const MIGRATION_012_HINT =
  "Migration 012 non appliquée : exécutez `supabase/migrations/012_support_space.sql` dans l'éditeur SQL Supabase, puis rechargez cette page.";

/** Erreur actionnable : colonne / table de la migration 012 absente. */
function supportDbError(error: { code?: string; message?: string } | null, ctx: string): Error {
  const code = error?.code ?? "";
  const msg = error?.message ?? "";
  if (
    code === "42703" ||
    code === "42P01" ||
    code === "PGRST200" ||
    code === "PGRST204" ||
    code === "PGRST205" ||
    /does not exist|schema cache|could not find/i.test(msg)
  ) {
    return new Error(`${ctx} : ${MIGRATION_012_HINT}`);
  }
  return friendlyDbError(error, ctx);
}

/** PostgREST renvoie les jointures en tableau ou objet ; on normalise défensivement. */
function first<T>(value: unknown): T | null {
  if (Array.isArray(value)) return (value[0] as T) ?? null;
  return (value as T) ?? null;
}

/** Découpe un tableau (les `in (...)` PostgREST sont limités par la longueur d'URL). */
function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Libellé de repli d'un compte support sans profil (dev principal historique). */
const OWNER_FALLBACK_NAME = "Dev principal";

type RawIncident = {
  id: string;
  delivery_id: string;
  type: IncidentType;
  status: IncidentStatus;
  note: string | null;
  created_at: string;
  returned_at: string | null;
  merchant_confirmed_at: string | null;
  resolution_note: string | null;
  resolution_kind: ResolutionKind | null;
  resolved_at: string | null;
  resolved_by: string | null;
  claimed_by: string | null;
  claimed_at: string | null;
  delivery?: unknown;
};

type RawDeliveryContext = {
  id: string;
  status: DeliveryStatus;
  payment_release_state?: PaymentReleaseState | null;
  otp_attempts?: number | null;
  computed_fee?: number | null;
  order?: unknown;
  employee?: unknown;
  company?: unknown;
};

/** Noms d'affichage des comptes support (profil), par identifiant. */
async function loadMemberNames(ids: string[]): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  const unique = [...new Set(ids.filter(Boolean))];
  if (unique.length === 0) return names;
  const admin = createServiceClient();
  for (const part of chunk(unique, 50)) {
    const { data } = await admin.from("support_members").select("id, display_name").in("id", part);
    (data ?? []).forEach((row) => names.set(row.id, row.display_name));
  }
  return names;
}

/** Chronologie des litiges (journal d'audit), regroupée par incident. */
async function loadTimelines(incidentIds: string[]): Promise<Map<string, DisputeEvent[]>> {
  const map = new Map<string, DisputeEvent[]>();
  if (incidentIds.length === 0) return map;
  const admin = createServiceClient();
  for (const part of chunk(incidentIds, 50)) {
    const { data, error } = await admin
      .from("support_audit_log")
      .select("id, action, actor_name, summary, created_at, target_id")
      .eq("target_type", "incident")
      .in("target_id", part)
      .order("created_at", { ascending: true });
    if (error) throw supportDbError(error, "Chronologie des litiges");
    (data ?? []).forEach((row) => {
      if (!row.target_id) return;
      const list = map.get(row.target_id) ?? [];
      list.push({
        id: row.id,
        action: row.action,
        actorName: row.actor_name,
        summary: row.summary,
        createdAt: row.created_at,
      });
      map.set(row.target_id, list);
    });
  }
  return map;
}

/**
 * File des litiges : les incidents non résolus (à traiter) puis les incidents
 * résolus (historique), les plus récents d'abord. Le Support voit TOUS les
 * litiges — dev principal comme admins.
 */
export async function getSupportQueue(limit = 300): Promise<SupportQueue> {
  const admin = createServiceClient();
  const { data, error } = await admin
    .from("delivery_incidents")
    .select(
      "id, delivery_id, type, status, note, created_at, returned_at, merchant_confirmed_at, resolution_note, resolution_kind, resolved_at, resolved_by, claimed_by, claimed_at, delivery:deliveries(id, status, payment_release_state, otp_attempts, computed_fee, order:orders(id, recipient_name, recipient_phone, merchant:merchants(name, contact)), employee:delivery_employees(name, contact), company:delivery_companies(id, name, contact, manager_phone))"
    )
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw supportDbError(error, "File des litiges Support");

  const raw = (data ?? []) as unknown as RawIncident[];
  const [names, timelines] = await Promise.all([
    loadMemberNames(raw.flatMap((r) => [r.claimed_by, r.resolved_by]).filter((v): v is string => Boolean(v))),
    loadTimelines(raw.map((r) => r.id)),
  ]);
  const nameOf = (id: string | null) => (id ? (names.get(id) ?? OWNER_FALLBACK_NAME) : null);

  const rows = raw.map((row) => {
    const delivery = first<RawDeliveryContext>(row.delivery);
    const order = first<{
      id?: string;
      recipient_name?: string | null;
      recipient_phone?: string | null;
      merchant?: unknown;
    }>(delivery?.order);
    const merchant = first<{ name?: string | null; contact?: string | null }>(order?.merchant);
    const employee = first<{ name?: string | null; contact?: string | null }>(delivery?.employee);
    const company = first<{
      id?: string;
      name?: string | null;
      contact?: string | null;
      manager_phone?: string | null;
    }>(delivery?.company);

    return {
      id: row.id,
      deliveryId: row.delivery_id,
      orderRef: `#SU-${shortId(order?.id ?? row.delivery_id)}`,
      incidentType: row.type ?? "autre",
      incidentStatus: row.status ?? "open",
      note: row.note,
      createdAt: row.created_at,
      returnedAt: row.returned_at,
      merchantConfirmedAt: row.merchant_confirmed_at,
      resolutionNote: row.resolution_note,
      resolutionKind: row.resolution_kind,
      resolvedAt: row.resolved_at,
      resolvedByName: row.resolved_at ? nameOf(row.resolved_by) : null,
      claimedById: row.claimed_by,
      claimedByName: nameOf(row.claimed_by),
      claimedAt: row.claimed_at,
      deliveryStatus: (delivery?.status ?? "assigned") as DeliveryStatus,
      paymentReleaseState: (delivery?.payment_release_state ?? "held") as PaymentReleaseState,
      otpAttempts: delivery?.otp_attempts ?? 0,
      deliveryFee: delivery?.computed_fee ?? null,
      recipientName: order?.recipient_name ?? null,
      merchantName: merchant?.name ?? null,
      companyId: company?.id ?? null,
      companyName: company?.name ?? null,
      courierName: employee?.name ?? null,
      companyPhone: company?.manager_phone ?? company?.contact ?? null,
      courierPhone: employee?.contact ?? null,
      merchantPhone: merchant?.contact ?? null,
      recipientPhone: order?.recipient_phone ?? null,
      awaitingOtpDecision:
        row.type === "otp_invalide" &&
        row.status !== "resolved" &&
        delivery?.status === "otp_pending_support",
      awaitingMerchantConfirm: row.status === "returned_to_merchant" && row.merchant_confirmed_at == null,
      timeline: timelines.get(row.id) ?? [],
    } satisfies SupportIncident;
  });

  return {
    open: rows.filter((r) => r.incidentStatus !== "resolved"),
    resolved: rows.filter((r) => r.incidentStatus === "resolved"),
  };
}

/** Sociétés supervisées par le Support : accès, zones, flotte, historique (W-01). */
export async function getCompaniesForSupport(): Promise<SupportCompany[]> {
  const admin = createServiceClient();
  const { data, error } = await admin
    .from("delivery_companies")
    .select(
      "id, name, contact, manager_name, manager_phone, manager_email, status, approved_at, suspended_at, archived_at, created_at, location:company_locations(lat, lng), zones:company_service_zones(id), employees:delivery_employees(id)"
    )
    .order("created_at", { ascending: true });
  if (error) throw supportDbError(error, "Sociétés (Support)");

  // Compte des livraisons par société : sert à décider supprimer vs archiver.
  const { data: deliveries, error: deliveriesError } = await admin
    .from("deliveries")
    .select("delivery_company_id, status")
    .not("delivery_company_id", "is", null)
    .limit(20000);
  if (deliveriesError) throw supportDbError(deliveriesError, "Sociétés (livraisons)");
  const totals = new Map<string, { all: number; delivered: number }>();
  (deliveries ?? []).forEach((d) => {
    const id = d.delivery_company_id as string;
    const entry = totals.get(id) ?? { all: 0, delivered: 0 };
    entry.all += 1;
    if (d.status === "delivered" || d.status === "closed") entry.delivered += 1;
    totals.set(id, entry);
  });

  // Le serveur archive dès qu'une offre existe, même sans livraison. Le même
  // critère doit être visible dans l'UI pour ne pas promettre une suppression.
  const { data: offers, error: offersError } = await admin
    .from("delivery_offers")
    .select("company_id")
    .limit(20000);
  if (offersError) throw supportDbError(offersError, "Sociétés (offres)");
  const offerTotals = new Map<string, number>();
  (offers ?? []).forEach((offer) => {
    const id = offer.company_id as string;
    offerTotals.set(id, (offerTotals.get(id) ?? 0) + 1);
  });

  return ((data ?? []) as unknown as Array<{
    id: string;
    name: string;
    contact: string | null;
    manager_name: string | null;
    manager_phone: string | null;
    manager_email: string | null;
    location?: { lat: number; lng: number } | { lat: number; lng: number }[] | null;
    status: SupportCompany["status"];
    approved_at: string | null;
    suspended_at: string | null;
    archived_at: string | null;
    created_at: string;
    zones?: { id: string }[];
    employees?: { id: string }[];
  }>).map((c) => {
    const location = Array.isArray(c.location) ? c.location[0] : c.location;
    return {
      id: c.id,
      name: c.name,
      contact: c.contact,
      managerName: c.manager_name,
      managerPhone: c.manager_phone ?? c.contact,
      managerEmail: c.manager_email,
      lat: location?.lat ?? null,
      lng: location?.lng ?? null,
      status: c.status,
      approvedAt: c.approved_at,
      suspendedAt: c.suspended_at,
      archivedAt: c.archived_at,
      createdAt: c.created_at,
      zoneCount: c.zones?.length ?? 0,
      courierCount: c.employees?.length ?? 0,
      deliveriesCount: totals.get(c.id)?.all ?? 0,
      deliveredCount: totals.get(c.id)?.delivered ?? 0,
      offersCount: offerTotals.get(c.id) ?? 0,
    };
  });
}

/** Équipe Support : dev(s) principal(aux) puis admins. Dev principal uniquement (page). */
export async function getSupportTeam(): Promise<SupportMember[]> {
  const admin = createServiceClient();
  const { data, error } = await admin
    .from("accounts")
    .select(
      "id, role, created_at, member:support_members(display_name, email, phone, active, created_at, deactivated_at)"
    )
    .in("role", ["support", "org", "support_admin"]);
  if (error) throw supportDbError(error, "Équipe Support");

  const members: SupportMember[] = [];
  for (const row of (data ?? []) as unknown as Array<{
    id: string;
    role: string;
    created_at: string | null;
    member?: unknown;
  }>) {
    const profile = first<{
      display_name: string;
      email: string | null;
      phone: string | null;
      active: boolean;
      created_at: string | null;
      deactivated_at: string | null;
    }>(row.member);
    const isAdmin = row.role === "support_admin";
    // Le dev principal n'a pas forcément de profil : l'email vient d'auth.users.
    const email = profile?.email ?? (isAdmin ? null : await getAuthEmail(admin, row.id));
    members.push({
      id: row.id,
      role: isAdmin ? "admin" : "owner",
      displayName: profile?.display_name ?? OWNER_FALLBACK_NAME,
      email,
      phone: profile?.phone ?? null,
      active: profile?.active ?? true,
      createdAt: profile?.created_at ?? row.created_at,
      deactivatedAt: profile?.deactivated_at ?? null,
    });
  }
  return members.sort((a, b) => {
    if (a.role !== b.role) return a.role === "owner" ? -1 : 1;
    return (a.createdAt ?? "").localeCompare(b.createdAt ?? "");
  });
}

/** Journal d'audit global (dev principal uniquement), le plus récent d'abord. */
export async function getAuditLog(limit = 150): Promise<AuditEntry[]> {
  const admin = createServiceClient();
  const { data, error } = await admin
    .from("support_audit_log")
    .select("id, action, actor_name, actor_role, target_type, target_id, summary, created_at")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw supportDbError(error, "Journal d'audit Support");
  return (data ?? []).map((row) => ({
    id: row.id,
    action: row.action,
    actorName: row.actor_name,
    actorRole: row.actor_role,
    targetType: row.target_type,
    targetId: row.target_id,
    summary: row.summary,
    createdAt: row.created_at,
  }));
}

/** Réglages du support (numéro WhatsApp Business unique). */
export async function getSupportSettings(): Promise<SupportSettings> {
  const admin = createServiceClient();
  const { data, error } = await admin
    .from("platform_settings")
    .select("support_whatsapp_number")
    .eq("id", 1)
    .maybeSingle();
  if (error) throw supportDbError(error, "Réglages Support");
  return { whatsappNumber: data?.support_whatsapp_number ?? null };
}

/**
 * Numéro WhatsApp Business du support, pour les surfaces PUBLIQUES ou non-support
 * (login, aide coursier, en-tête gestionnaire). Ne jette jamais : un numéro
 * indisponible ne doit pas casser une page — on retombe sur `null`.
 */
export async function getSupportWhatsappNumber(): Promise<string | null> {
  try {
    const { whatsappNumber } = await getSupportSettings();
    return normalizePhone(whatsappNumber);
  } catch {
    return null;
  }
}

/** Nombre de litiges résolus sur les `days` derniers jours (indicateur du tableau de bord). */
export function countResolvedLastDays(resolved: SupportIncident[], days = 7): number {
  const since = Date.now() - days * 24 * 60 * 60 * 1000;
  return resolved.filter((i) => i.resolvedAt && new Date(i.resolvedAt).getTime() >= since).length;
}
