"use server";

/**
 * lib/sugu/support/actions.ts
 * Actions serveur du Support Sugu.
 *
 * Périmètre (PRD « minimal Support resolution is MVP scope ») :
 *   · `resolveOtpIncident` — débloque un incident OTP épuisé : libérer le
 *     paiement produit (BR-10) ou le bloquer (BR-13). Motif obligatoire,
 *     acteur enregistré. C'est LA seule voie de libération sans OTP.
 *   · `confirmMerchantReturnReceived` — le Support atteste la réception
 *     physique du retour par le marchand (BR-12).
 *   · `setCompanyStatus` — approuver / suspendre une société (W-01, FR-02) ;
 *     seule une société `approved` reçoit des offres de dispatch.
 *
 * Autorisation : `requireSupport()` puis la matrice `lib/sugu/permissions.ts`
 * (`resolve_incident`, `confirm_return`, `verify_suspend_company`). Le refus
 * est renvoyé au client, jamais contourné.
 */
import { revalidatePath } from "next/cache";
import { createServiceClient } from "@/lib/supabase/service-client";
import { suguCommerce } from "@/lib/sugu/integrations/adapter";
import { can } from "@/lib/sugu/permissions";
import { requireSupport } from "./guard";
import type { CompanyStatus } from "@/lib/supabase/types";
import type { OtpResolution } from "./types";

type ActionResult = { ok: true } | { ok: false; error: string };

/** Revalide toute la surface Support après une écriture. */
function revalidateSupport() {
  revalidatePath("/org", "layout");
}

/**
 * Clôt les incidents ouverts d'une livraison en enregistrant l'acteur, le
 * motif et l'horodatage. Idempotent : les lignes déjà résolues ne sont pas
 * re-touchées (`.is("resolved_at", null)`).
 */
async function closeOpenIncidents(
  admin: ReturnType<typeof createServiceClient>,
  deliveryId: string,
  resolvedBy: string,
  note: string
): Promise<void> {
  await admin
    .from("delivery_incidents")
    .update({
      status: "resolved",
      resolved_by: resolvedBy,
      resolution_note: note.slice(0, 500),
      resolved_at: new Date().toISOString(),
    })
    .eq("delivery_id", deliveryId)
    .is("resolved_at", null);
}

/* ─────────────────────────────────────────────────────────────
   Incident OTP épuisé — libérer ou bloquer le paiement (BR-10/13)
   ───────────────────────────────────────────────────────────── */
export async function resolveOtpIncident(
  deliveryId: string,
  resolution: OtpResolution
): Promise<ActionResult> {
  const auth = await requireSupport();
  if (!auth.ok) return { ok: false, error: "forbidden" };
  if (!can(auth.role, "resolve_incident")) return { ok: false, error: "forbidden" };
  if (!deliveryId) return { ok: false, error: "Livraison introuvable." };

  const decision = resolution?.decision;
  if (decision !== "release" && decision !== "block") {
    return { ok: false, error: "Décision invalide." };
  }
  const reason = (resolution?.reason ?? "").trim();
  if (!reason) return { ok: false, error: "Motif de résolution requis." };

  try {
    const admin = createServiceClient();
    const { data: delivery, error } = await admin
      .from("deliveries")
      .select(
        "id, status, computed_fee, delivery_company_id, delivery_employee_id, payment_release_state, order:orders(biolink_order_id)"
      )
      .eq("id", deliveryId)
      .maybeSingle();
    if (error) return { ok: false, error: "Lecture impossible." };
    if (!delivery) return { ok: false, error: "Livraison introuvable." };
    if (delivery.payment_release_state === "released") {
      return { ok: false, error: "Paiement déjà libéré." };
    }

    const order = Array.isArray(delivery.order) ? delivery.order[0] : delivery.order;
    const orderRef =
      (order as { biolink_order_id?: string } | null | undefined)?.biolink_order_id ?? delivery.id;
    const nowIso = new Date().toISOString();

    if (decision === "release") {
      // Libération exceptionnelle par le Support : elle passe par le même
      // contrat que l'OTP (BR-10) — jamais un contournement local.
      const released = await suguCommerce.releaseProductPayment(orderRef);
      if (!released.released) {
        return { ok: false, error: "Libération du paiement refusée par Sugu." };
      }

      const { error: updateError } = await admin
        .from("deliveries")
        .update({
          payment_release_state: "released",
          status: "delivered",
          otp_verified_at: nowIso,
          otp_locked_until: null,
        })
        .eq("id", deliveryId);
      if (updateError) return { ok: false, error: "Enregistrement impossible." };

      // Espèces à rapprocher par la société, au même titre qu'une livraison
      // OTP-validée (FR-14, W-07). Best-effort : n'annule pas la libération.
      if (
        delivery.delivery_company_id &&
        delivery.delivery_employee_id &&
        delivery.computed_fee != null
      ) {
        await admin.from("cash_reconciliations").insert({
          company_id: delivery.delivery_company_id,
          delivery_id: deliveryId,
          employee_id: delivery.delivery_employee_id,
          expected_amount: delivery.computed_fee,
          status: "due",
        });
      }

      await closeOpenIncidents(admin, deliveryId, auth.userId, `Paiement libéré par le Support : ${reason}`);
      revalidateSupport();
      return { ok: true };
    }

    /* Décision « bloquer » : le paiement reste détenu, la commande retourne au
       marchand ; aucune livraison n'est comptée ni facturée (BR-13). */
    const { error: blockError } = await admin
      .from("deliveries")
      .update({
        payment_release_state: "blocked",
        status: "returned",
        returned_at: nowIso,
        otp_locked_until: null,
      })
      .eq("id", deliveryId);
    if (blockError) return { ok: false, error: "Enregistrement impossible." };

    await suguCommerce.confirmMerchantReturn(orderRef).catch(() => undefined);
    await closeOpenIncidents(admin, deliveryId, auth.userId, `Paiement bloqué par le Support : ${reason}`);

    revalidateSupport();
    return { ok: true };
  } catch {
    return { ok: false, error: "Résolution impossible, réessayez." };
  }
}

/* ─────────────────────────────────────────────────────────────
   Retour marchand — confirmation de réception (BR-12)
   ───────────────────────────────────────────────────────────── */
export async function confirmMerchantReturnReceived(deliveryId: string): Promise<ActionResult> {
  const auth = await requireSupport();
  if (!auth.ok) return { ok: false, error: "forbidden" };
  if (!can(auth.role, "confirm_return")) return { ok: false, error: "forbidden" };
  if (!deliveryId) return { ok: false, error: "Livraison introuvable." };

  try {
    const admin = createServiceClient();
    const nowIso = new Date().toISOString();
    const { data: updated, error } = await admin
      .from("delivery_incidents")
      .update({
        merchant_confirmed_at: nowIso,
        status: "resolved",
        resolved_by: auth.userId,
        resolution_note: "Retour physiquement reçu par le marchand — confirmé par le Support.",
        resolved_at: nowIso,
      })
      .eq("delivery_id", deliveryId)
      .eq("status", "returned_to_merchant")
      .is("merchant_confirmed_at", null)
      .select("id");
    if (error) return { ok: false, error: "Confirmation impossible." };
    if (!updated || updated.length === 0) {
      return { ok: false, error: "Aucun retour en attente de confirmation." };
    }

    revalidateSupport();
    return { ok: true };
  } catch {
    return { ok: false, error: "Confirmation impossible." };
  }
}

/* ─────────────────────────────────────────────────────────────
   Sociétés — approbation / suspension (W-01, FR-02)
   ───────────────────────────────────────────────────────────── */
export async function setCompanyStatus(companyId: string, status: CompanyStatus): Promise<ActionResult> {
  const auth = await requireSupport();
  if (!auth.ok) return { ok: false, error: "forbidden" };
  if (!can(auth.role, "verify_suspend_company")) return { ok: false, error: "forbidden" };
  if (!companyId) return { ok: false, error: "Société introuvable." };
  if (status !== "pending" && status !== "approved" && status !== "suspended") {
    return { ok: false, error: "Statut invalide." };
  }

  try {
    const admin = createServiceClient();
    const nowIso = new Date().toISOString();
    const patch =
      status === "approved"
        ? { status, approved_at: nowIso, suspended_at: null }
        : status === "suspended"
          ? { status, suspended_at: nowIso }
          : { status, suspended_at: null };

    const { data, error } = await admin
      .from("delivery_companies")
      .update(patch)
      .eq("id", companyId)
      .select("id");
    if (error) return { ok: false, error: "Mise à jour impossible." };
    if (!data || data.length === 0) return { ok: false, error: "Société introuvable." };

    revalidateSupport();
    return { ok: true };
  } catch {
    return { ok: false, error: "Mise à jour impossible." };
  }
}
