/**
 * lib/sugu/support/queries.ts
 * Couche d'adaptation données de la surface Support Sugu.
 *
 * Lectures via le client service-role (comme les autres modules), après le
 * garde `requireSupport()`. La RLS 005 accorde en plus au Support une lecture
 * explicite des incidents, des offres, des rapprochements et des notations
 * (défense en profondeur). Aucune écriture ici : tout passe par `actions.ts`.
 */
import { createServiceClient } from "@/lib/supabase/service-client";
import { friendlyDbError } from "@/lib/sugu/queries";
import { shortId } from "@/lib/sugu/format";
import type { DeliveryStatus, IncidentStatus, IncidentType, PaymentReleaseState } from "@/lib/supabase/types";
import type { SupportCompany, SupportIncident, SupportQueue } from "./types";

/** PostgREST renvoie les jointures en tableau ; on normalise défensivement. */
function first<T>(value: unknown): T | null {
  if (Array.isArray(value)) return (value[0] as T) ?? null;
  return (value as T) ?? null;
}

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
  resolved_at: string | null;
  delivery?: unknown;
};

type RawDeliveryContext = {
  id: string;
  status: DeliveryStatus;
  payment_release_state?: PaymentReleaseState | null;
  otp_attempts?: number | null;
  order?: unknown;
  employee?: unknown;
};

/**
 * File d'incidents Support : les incidents non résolus (à traiter) puis les
 * incidents résolus (historique), les plus récents d'abord.
 */
export async function getSupportQueue(): Promise<SupportQueue> {
  const admin = createServiceClient();
  const { data, error } = await admin
    .from("delivery_incidents")
    .select(
      "id, delivery_id, type, status, note, created_at, returned_at, merchant_confirmed_at, resolution_note, resolved_at, delivery:deliveries(id, status, payment_release_state, otp_attempts, order:orders(id, recipient_name, merchant:merchants(name)), employee:delivery_employees(name, company:delivery_companies(name)))"
    )
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) throw friendlyDbError(error, "File d'incidents Support");

  const rows = ((data ?? []) as unknown as RawIncident[]).map((row) => {
    const delivery = first<RawDeliveryContext>(row.delivery);
    const order = first<{ id?: string; recipient_name?: string | null; merchant?: unknown }>(delivery?.order);
    const merchant = first<{ name?: string | null }>(order?.merchant);
    const employee = first<{ name?: string | null; company?: unknown }>(delivery?.employee);
    const company = first<{ name?: string | null }>(employee?.company);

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
      resolvedAt: row.resolved_at,
      deliveryStatus: (delivery?.status ?? "assigned") as DeliveryStatus,
      paymentReleaseState: (delivery?.payment_release_state ?? "held") as PaymentReleaseState,
      otpAttempts: delivery?.otp_attempts ?? 0,
      recipientName: order?.recipient_name ?? null,
      merchantName: merchant?.name ?? null,
      companyName: company?.name ?? null,
      courierName: employee?.name ?? null,
      awaitingOtpDecision:
        row.type === "otp_invalide" &&
        row.status !== "resolved" &&
        delivery?.status === "otp_pending_support",
      awaitingMerchantConfirm: row.status === "returned_to_merchant" && row.merchant_confirmed_at == null,
    } satisfies SupportIncident;
  });

  return {
    open: rows.filter((r) => r.incidentStatus !== "resolved"),
    resolved: rows.filter((r) => r.incidentStatus === "resolved"),
  };
}

/** Sociétés supervisées par le Support : approbation, zones, flotte (W-01). */
export async function getCompaniesForSupport(): Promise<SupportCompany[]> {
  const admin = createServiceClient();
  const { data, error } = await admin
    .from("delivery_companies")
    .select("id, name, contact, status, approved_at, suspended_at, zones:company_service_zones(id), employees:delivery_employees(id)")
    .order("created_at", { ascending: true });
  if (error) throw friendlyDbError(error, "Sociétés (Support)");

  return ((data ?? []) as unknown as Array<{
    id: string;
    name: string;
    contact: string | null;
    status: SupportCompany["status"];
    approved_at: string | null;
    suspended_at: string | null;
    zones?: { id: string }[];
    employees?: { id: string }[];
  }>).map((c) => ({
    id: c.id,
    name: c.name,
    contact: c.contact,
    status: c.status,
    approvedAt: c.approved_at,
    suspendedAt: c.suspended_at,
    zoneCount: c.zones?.length ?? 0,
    courierCount: c.employees?.length ?? 0,
  }));
}
