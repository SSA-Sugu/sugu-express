/**
 * lib/sugu/employee/actions.ts
 * Actions serveur de l'espace livreur (PWA) : disponibilité, points d'étape
 * de mission, signalement d'incident, messages.
 *
 * Chaque action :
 *  1. résout le coursier via `requireEmployee()` (rôle `employee`) ;
 *  2. borne TOUTES les lectures/écritures à `employeeId`
 *     (`.eq("delivery_employee_id", …)` / `.eq("employee_id", …)`), donc une
 *     mission ou une conversation d'un autre coursier ne peut ni être lue ni
 *     être modifiée — l'appartenance est appliquée côté serveur, pas masquée.
 *
 * Ordre des points d'étape (règle métier, spécification) :
 *   to_pickup → picked_up → to_client — chaque écriture vérifie que le jalon
 *   PRÉCÉDENT existe avant de poser le suivant ; impossible de marquer une
 *   étape avant la précédente. Chaque jalon est un horodatage auditable posé
 *   côté serveur. Les actions sont idempotentes (rejouer un jalon déjà posé
 *   renvoie ok) pour tolérer la file hors-ligne et les doubles appuis.
 *
 * Étape finale (livraison) : elle n'est PLUS un simple jalon. Le coursier doit
 * saisir le code OTP communiqué par le client (`submitDeliveryOtp`), vérifié
 * via la couture Sugu (`integrations`). Sur OTP valide la mission passe
 * `delivered`, les espèces sont déclarées encaissées et le paiement produit est
 * libéré (BR-09/10, FR-11/12). Sur OTP invalide répété, la mission bascule
 * `otp_pending_support` avec un incident `otp_invalide` et le paiement RESTE
 * détenu — jamais de complétion forcée (BR-13). La valeur OTP n'est jamais
 * stockée dans app_sugu.
 *
 * Contrat de retour aligné sur les composants clients : `{ ok } | { ok, error }`.
 * En mode démo (backend absent / non migré), une écriture impossible devient
 * un no-op `ok:true` pour que l'interaction reste démontrable ; en mode
 * strict, l'erreur réelle est renvoyée.
 */
"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createServiceClient } from "@/lib/supabase/service-client";
import { suguCommerce } from "@/lib/sugu/integrations/adapter";
import { buildCodPaymentUrl } from "./cod-link";
import { requireEmployee } from "./guard";
import { EMPLOYEE_DEMO_FALLBACK } from "./mock";
import {
  READ_ONLY_STATUSES,
  REPORTABLE_INCIDENT_TYPES,
  RETURNABLE_INCIDENT_TYPES,
  type Checkpoint,
  type IncidentType,
} from "./types";

type ActionResult = { ok: true } | { ok: false; error: string };

/* Paramètres d'anti-abus du flux OTP (BR-09, BR-13). */
const MAX_OTP_ATTEMPTS = 3;
const OTP_LOCK_MINUTES = 15;
const OTP_COOLDOWN_SECONDS = 30;

/** Revalide toutes les surfaces de l'espace livreur après une écriture. */
function revalidateEmployee() {
  revalidatePath("/employee", "layout");
}

/* ─────────────────────────────────────────────────────────────
   Disponibilité — « Disponible / Indisponible »
   ───────────────────────────────────────────────────────────── */
export async function setAvailability(available: boolean): Promise<ActionResult> {
  const auth = await requireEmployee();
  if (!auth.ok) return { ok: false, error: "forbidden" };

  try {
    const admin = createServiceClient();
    const { error } = await admin
      .from("delivery_employees")
      .update({ available })
      .eq("id", auth.employeeId);
    if (error) return { ok: false, error: "Mise à jour impossible." };

    revalidateEmployee();
    return { ok: true };
  } catch {
    if (EMPLOYEE_DEMO_FALLBACK) return { ok: true };
    return { ok: false, error: "Mise à jour impossible." };
  }
}

/* ─────────────────────────────────────────────────────────────
   Points d'étape de mission (checkpoints ordonnés, audités)
   ───────────────────────────────────────────────────────────── */

/** Jalon précédent exigé pour chaque point d'étape (ordre imposé). */
const REQUIRED_PREVIOUS: Record<Checkpoint, keyof CheckpointRow | null> = {
  to_pickup: null,
  picked_up: "route_to_pickup_at",
  to_client: "picked_up_at",
};

const CHECKPOINT_COLUMN: Record<Checkpoint, keyof CheckpointRow> = {
  to_pickup: "route_to_pickup_at",
  picked_up: "picked_up_at",
  to_client: "route_to_client_at",
};

const ORDER_ERROR: Record<Checkpoint, string> = {
  to_pickup: "Mission introuvable.",
  picked_up: "Démarrez d'abord la route vers le restaurant.",
  to_client: "Confirmez d'abord la récupération de la commande.",
};

type CheckpointRow = {
  route_to_pickup_at: string | null;
  picked_up_at: string | null;
  route_to_client_at: string | null;
};

export async function advanceMission(deliveryId: string, checkpoint: Checkpoint): Promise<ActionResult> {
  const auth = await requireEmployee();
  if (!auth.ok) return { ok: false, error: "forbidden" };
  if (!deliveryId || !checkpoint) return { ok: false, error: "Requête incomplète." };

  try {
    const admin = createServiceClient();

    // La mission doit appartenir au coursier connecté.
    const { data: delivery, error } = await admin
      .from("deliveries")
      .select("id, status, route_to_pickup_at, picked_up_at, route_to_client_at")
      .eq("id", deliveryId)
      .eq("delivery_employee_id", auth.employeeId)
      .maybeSingle();
    if (error) return { ok: false, error: "Lecture impossible." };
    if (!delivery) {
      if (EMPLOYEE_DEMO_FALLBACK) return { ok: true };
      return { ok: false, error: "Mission introuvable." };
    }
    if (delivery.status !== "assigned") return { ok: false, error: "Cette mission est déjà clôturée." };

    // Ordre des jalons : le précédent doit exister (sauf pour le premier).
    const required = REQUIRED_PREVIOUS[checkpoint];
    if (required && !delivery[required]) return { ok: false, error: ORDER_ERROR[checkpoint] };

    // Idempotence : rejouer un jalon déjà posé est un succès sans écriture
    // (file hors-ligne, double appui, retry réseau).
    const column = CHECKPOINT_COLUMN[checkpoint];
    if (delivery[column]) return { ok: true };

    const nowIso = new Date().toISOString();
    const { data: updated, error: updateError } = await admin
      .from("deliveries")
      .update({ [column]: nowIso })
      .eq("id", deliveryId)
      .eq("delivery_employee_id", auth.employeeId)
      .select("id");
    if (updateError) return { ok: false, error: "Confirmation impossible." };
    if (!updated || updated.length === 0) {
      if (EMPLOYEE_DEMO_FALLBACK) return { ok: true };
      return { ok: false, error: "Mission introuvable." };
    }

    // Démarrer une course = être occupé (BR-06) : le premier jalon verrouille
    // le bouton « Disponible » des pages Missions et Profil sur Indisponible.
    // Best-effort : l'échec de cette écriture secondaire ne doit pas annuler
    // un jalon déjà validé. La disponibilité est restaurée par la fin de
    // mission (OTP valide, retour, escalade Support).
    await admin
      .from("delivery_employees")
      .update({ available: false })
      .eq("id", auth.employeeId);

    revalidateEmployee();
    return { ok: true };
  } catch {
    if (EMPLOYEE_DEMO_FALLBACK) return { ok: true };
    return { ok: false, error: "Confirmation impossible." };
  }
}

/* ──────────────────────────────────────────────
   OTP de livraison — étape finale (BR-09/10/13, FR-11/12, W-05)
   ────────────────────────────────────────────── */

/** Ajoute `minutes` / `seconds` à l'instant présent (ISO). */
function isoIn(minutes = 0, seconds = 0): string {
  return new Date(Date.now() + minutes * 60_000 + seconds * 1_000).toISOString();
}

/**
 * Confirme la livraison en vérifiant le code OTP saisi par le coursier.
 * La valeur OTP n'est JAMAIS persistée : seul l'horodatage de vérification,
 * le compteur de tentatives et l'état de libération du paiement sont écrits.
 *
 * Flux :
 *  · OTP valide → `otp_verified_at`, `cash_collected=true`,
 *    `payment_release_state='released'`, `status='delivered'` (le trigger pose
 *    `delivered_at`), libération du paiement produit via la couture Sugu, une
 *    ligne de rapprochement d'espèces attendue (FR-14) et le coursier
 *    redevient disponible.
 *  · OTP invalide → incrémente `otp_attempts` ; au-delà du seuil, verrouille,
 *    crée un incident `otp_invalide`, bascule `otp_pending_support` et laisse
 *    le paiement `held` (jamais de complétion forcée, BR-13).
 */
export async function submitDeliveryOtp(deliveryId: string, code: string): Promise<ActionResult> {
  const auth = await requireEmployee();
  if (!auth.ok) return { ok: false, error: "forbidden" };

  const trimmedCode = code.trim();
  if (!deliveryId) return { ok: false, error: "Mission introuvable." };
  if (!trimmedCode) return { ok: false, error: "Saisissez le code client." };

  try {
    const admin = createServiceClient();

    const { data: delivery, error } = await admin
      .from("deliveries")
      .select(
        "id, status, computed_fee, delivery_company_id, otp_attempts, otp_locked_until, route_to_client_at, order:orders(id, biolink_order_id, payment_method, payment_status, product_total, delivery_cash, merchant_id)"
      )
      .eq("id", deliveryId)
      .eq("delivery_employee_id", auth.employeeId)
      .maybeSingle();
    if (error) return { ok: false, error: "Lecture impossible." };
    if (!delivery) {
      if (EMPLOYEE_DEMO_FALLBACK) return { ok: true };
      return { ok: false, error: "Mission introuvable." };
    }

    if (delivery.status === "otp_pending_support") {
      return { ok: false, error: "Code bloqué — le support Sugu traite cette livraison." };
    }
    if (delivery.status !== "assigned") {
      return { ok: false, error: "Cette mission est déjà clôturée." };
    }
    if (!delivery.route_to_client_at) {
      return { ok: false, error: "Démarrez d'abord la route vers le client." };
    }

    // Anti-abus : un verrou actif bloque toute nouvelle tentative.
    const lockedUntil = delivery.otp_locked_until ? new Date(delivery.otp_locked_until).getTime() : 0;
    if (lockedUntil > Date.now()) {
      const mins = Math.max(1, Math.ceil((lockedUntil - Date.now()) / 60_000));
      return { ok: false, error: `Trop de tentatives — réessayez dans ${mins} min.` };
    }

    const order = Array.isArray(delivery.order) ? delivery.order[0] : delivery.order;
    const orderRow = order as {
      id?: string;
      biolink_order_id?: string;
      payment_method?: string;
      payment_status?: string;
      product_total?: number;
      delivery_cash?: number;
      merchant_id?: string;
    } | null | undefined;
    const orderRef = orderRow?.biolink_order_id ?? delivery.id;
    const isCodPaidOnline = orderRow?.payment_status === "cash_on_delivery_paid_online";
    const isCod =
      !isCodPaidOnline &&
      (orderRow?.payment_method === "cash_on_delivery" ||
        orderRow?.payment_status === "cash_on_delivery");

    const verification = await suguCommerce.verifyDeliveryOtp(orderRef, trimmedCode);
    const attempts = (delivery.otp_attempts ?? 0) + 1;

    /* ── OTP VALIDE : livraison confirmée ── */
    if (verification.valid) {
      const nowIso = new Date().toISOString();

      if (isCod) {
        /* CAS 1 : PAIEMENT À LA LIVRAISON (COD)
         * Aucun fond en séquestre à débloquer via l'API Sugu : le client règle
         * en espèces au coursier (frais de course + montant des produits pour le marchand).
         * La libération des fonds produits dépend de la remise physique au marchand.
         */
        const productTotal = Number(orderRow?.product_total ?? 0);

        const { data: confirmedCod, error: updateError } = await admin
          .from("deliveries")
          .update({
            otp_verified_at: nowIso,
            otp_attempts: attempts,
            otp_locked_until: null,
            cash_collected: true,
            merchant_cash_collected: true,
            merchant_cash_amount: productTotal,
            payment_release_state: "held",
            status: "delivered",
          })
          .eq("id", deliveryId)
          .eq("delivery_employee_id", auth.employeeId)
          .eq("status", "assigned")
          .select("id");
        if (updateError) return { ok: false, error: "Confirmation impossible." };
        if (!confirmedCod?.length) {
          return { ok: false, error: "Cette mission a déjà été confirmée par une autre tentative." };
        }

        // Traçabilité dédiée du règlement d'espèces pour le marchand
        if (orderRow?.id && orderRow?.merchant_id) {
          await admin.from("merchant_cash_settlements").insert({
            delivery_id: deliveryId,
            order_id: orderRow.id,
            merchant_id: orderRow.merchant_id,
            employee_id: auth.employeeId,
            amount: productTotal,
            status: "pending_remittance",
            collected_at: nowIso,
          });
        }
      } else if (isCodPaidOnline) {
        /* CAS 1 bis : COD dont les produits ont été réglés par le lien.
         * Aucun fond en séquestre, aucune remise d'espèces produit : la
         * livraison se clôture normalement après l'OTP.
         */
        const { data: confirmedReleased, error: updateError } = await admin
          .from("deliveries")
          .update({
            otp_verified_at: nowIso,
            otp_attempts: attempts,
            otp_locked_until: null,
            cash_collected: true,
            payment_release_state: "released",
            status: "delivered",
          })
          .eq("id", deliveryId)
          .eq("delivery_employee_id", auth.employeeId)
          .eq("status", "assigned")
          .select("id");
        if (updateError) return { ok: false, error: "Confirmation impossible." };
        if (!confirmedReleased?.length) {
          return { ok: false, error: "Cette mission a déjà été confirmée par une autre tentative." };
        }
      } else {
        /* CAS 2 : PAIEMENT EN LIGNE (Fonds en séquestre)
         * Le déblocage du paiement produit détenu par Sugu (BR-10) DOIT être
         * confirmé avant de marquer payment_release_state comme "released".
         */
        const releaseResult = await suguCommerce.releaseProductPayment(orderRef, verification.releaseToken);
        if (!releaseResult.released) {
          return {
            ok: false,
            error: releaseResult.reason
              ? `Le déblocage du paiement n'a pas été confirmé par SUGU (${releaseResult.reason}). Réessayez.`
              : "Le déblocage du paiement n'a pas pu être confirmé par SUGU. Réessayez.",
          };
        }

        const { data: confirmedReleased, error: updateError } = await admin
          .from("deliveries")
          .update({
            otp_verified_at: nowIso,
            otp_attempts: attempts,
            otp_locked_until: null,
            cash_collected: true,
            payment_release_state: "released",
            status: "delivered",
          })
          .eq("id", deliveryId)
          .eq("delivery_employee_id", auth.employeeId)
          .eq("status", "assigned")
          .select("id");
        if (updateError) return { ok: false, error: "Confirmation impossible." };
        if (!confirmedReleased?.length) {
          return { ok: false, error: "Cette mission a déjà été confirmée par une autre tentative." };
        }
      }

      // Le coursier redevient disponible pour un nouvel envoi.
      await admin.from("delivery_employees").update({ available: true }).eq("id", auth.employeeId);

      // Espèces frais de livraison à rapprocher par la société (FR-14, W-07).
      if (delivery.delivery_company_id && delivery.computed_fee != null) {
        await admin.from("cash_reconciliations").insert({
          company_id: delivery.delivery_company_id,
          delivery_id: deliveryId,
          employee_id: auth.employeeId,
          expected_amount: delivery.computed_fee,
          status: "due",
        });
      }

      revalidateEmployee();
      return { ok: true };
    }

    /* ── OTP INVALIDE : anti-abus puis escalade Support (BR-13) ── */
    if (attempts >= MAX_OTP_ATTEMPTS) {
      await admin
        .from("deliveries")
        .update({
          otp_attempts: attempts,
          otp_locked_until: isoIn(OTP_LOCK_MINUTES),
          payment_release_state: "held",
          status: "otp_pending_support",
        })
        .eq("id", deliveryId)
        .eq("delivery_employee_id", auth.employeeId);

      await admin.from("delivery_incidents").insert({
        delivery_id: deliveryId,
        employee_id: auth.employeeId,
        type: "otp_invalide",
        status: "open",
        note: `Code OTP invalide après ${attempts} tentative(s). Paiement détenu, escalade Support.`,
      });

      // La livraison est escaladée : le coursier redevient disponible pendant
      // que le Support tranche (BR-13). Il garde la mission dans son espace.
      await admin.from("delivery_employees").update({ available: true }).eq("id", auth.employeeId);

      revalidateEmployee();
      return { ok: false, error: "Code incorrect répété — livraison transmise au support Sugu." };
    }

    // Tentative infructueuse isolée : cooldown court, la mission reste en cours.
    await admin
      .from("deliveries")
      .update({ otp_attempts: attempts, otp_locked_until: isoIn(0, OTP_COOLDOWN_SECONDS) })
      .eq("id", deliveryId)
      .eq("delivery_employee_id", auth.employeeId);

    const remaining = MAX_OTP_ATTEMPTS - attempts;
    return {
      ok: false,
      error: `Code incorrect. ${remaining} tentative${remaining > 1 ? "s" : ""} restante${remaining > 1 ? "s" : ""}.`,
    };
  } catch {
    if (EMPLOYEE_DEMO_FALLBACK) return { ok: true };
    return { ok: false, error: "Vérification impossible, réessayez." };
  }
}

/* ─────────────────────────────────────────────────────────────
   Incident — « Signaler un problème » (état visible, jamais silencieux)
   ───────────────────────────────────────────────────────────── */
export async function reportIssue(
  deliveryId: string,
  type: IncidentType,
  note: string
): Promise<ActionResult> {
  const auth = await requireEmployee();
  if (!auth.ok) return { ok: false, error: "forbidden" };

  const trimmed = note.trim();
  if (!deliveryId) return { ok: false, error: "Mission introuvable." };
  if (!REPORTABLE_INCIDENT_TYPES.includes(type)) {
    return { ok: false, error: "Motif de signalement invalide." };
  }
  if (!trimmed) return { ok: false, error: "Décrivez le problème en quelques mots." };

  // Incidents entraînant un retour de la commande au marchand (W-06, BR-12).
  const returnsToMerchant = RETURNABLE_INCIDENT_TYPES.has(type);

  try {
    const admin = createServiceClient();

    // L'incident ne peut viser qu'une mission du coursier, encore en cours.
    const { data: delivery, error } = await admin
      .from("deliveries")
      .select("id, status, order:orders(biolink_order_id)")
      .eq("id", deliveryId)
      .eq("delivery_employee_id", auth.employeeId)
      .maybeSingle();
    if (error) return { ok: false, error: "Lecture impossible." };
    if (!delivery || delivery.status !== "assigned") {
      if (EMPLOYEE_DEMO_FALLBACK) return { ok: true };
      return { ok: false, error: "Mission introuvable." };
    }

    const nowIso = new Date().toISOString();
    const { error: insertError } = await admin.from("delivery_incidents").insert({
      delivery_id: deliveryId,
      employee_id: auth.employeeId,
      type,
      status: returnsToMerchant ? "returned_to_merchant" : "open",
      note: trimmed.slice(0, 500),
      ...(returnsToMerchant ? { returned_at: nowIso } : {}),
    });
    if (insertError) return { ok: false, error: "Signalement impossible, réessayez." };

    /* ── Retour marchand : la mission ne peut plus avancer (BR-12) ── */
    if (returnsToMerchant) {
      await admin
        .from("deliveries")
        .update({ status: "returned", returned_at: nowIso })
        .eq("id", deliveryId)
        .eq("delivery_employee_id", auth.employeeId);

      // Le coursier redevient disponible pour un nouvel envoi.
      await admin
        .from("delivery_employees")
        .update({ available: true })
        .eq("id", auth.employeeId);

      // Confirmation du retour côté Sugu (BR-12) — non bloquant : le journal
      // app_sugu reste la source d'audit si la couture commerce est absente.
      const order = Array.isArray(delivery.order) ? delivery.order[0] : delivery.order;
      const orderRef =
        (order as { biolink_order_id?: string } | null | undefined)?.biolink_order_id ?? delivery.id;
      await suguCommerce.confirmMerchantReturn(orderRef).catch(() => undefined);
    }

    revalidateEmployee();
    return { ok: true };
  } catch {
    if (EMPLOYEE_DEMO_FALLBACK) return { ok: true };
    return { ok: false, error: "Signalement impossible, réessayez." };
  }
}

/* ─────────────────────────────────────────────────────────────
   Messages — fils scopés par livraison (marchand / client)
   ───────────────────────────────────────────────────────────── */
export async function sendEmployeeMessage(conversationId: string, content: string): Promise<ActionResult> {
  const auth = await requireEmployee();
  if (!auth.ok) return { ok: false, error: "forbidden" };

  const trimmed = content.trim();
  if (!conversationId) return { ok: false, error: "Conversation introuvable." };
  if (!trimmed) return { ok: false, error: "Message vide." };

  try {
    const admin = createServiceClient();

    // La conversation doit appartenir au coursier connecté.
    const { data: conversation, error } = await admin
      .from("express_conversations")
      .select("id, delivery:deliveries(status)")
      .eq("id", conversationId)
      .eq("employee_id", auth.employeeId)
      .maybeSingle();
    if (error) return { ok: false, error: "Lecture impossible." };
    if (!conversation) {
      if (EMPLOYEE_DEMO_FALLBACK) return { ok: true };
      return { ok: false, error: "Conversation introuvable." };
    }

    // Lecture seule après clôture : la mission est terminée ou bloquée
    // (FR-17, BR-16). L'autorisation est appliquée côté serveur, pas masquée.
    const delivery = Array.isArray(conversation.delivery)
      ? conversation.delivery[0]
      : conversation.delivery;
    if (delivery && READ_ONLY_STATUSES.has(delivery.status)) {
      return { ok: false, error: "Conversation en lecture seule : la mission est terminée." };
    }

    const { error: insertError } = await admin.from("express_messages").insert({
      conversation_id: conversationId,
      sender_role: "employee",
      content: trimmed.slice(0, 1000),
    });
    if (insertError) return { ok: false, error: "Envoi impossible, réessayez." };

    revalidateEmployee();
    return { ok: true };
  } catch {
    if (EMPLOYEE_DEMO_FALLBACK) return { ok: true };
    return { ok: false, error: "Envoi impossible, réessayez." };
  }
}

/**
 * Ouvre (ou crée) le fil MARCHAND d'une mission puis redirige vers la page
 * conversation. Le coursier n'échange dans l'app qu'avec la boutique de
 * retrait (migration 007) : il n'y a plus de fil « client », le destinataire
 * se contacte par appel téléphonique.
 */
export async function openMissionChat(deliveryId: string): Promise<void> {
  const auth = await requireEmployee();
  if (!auth.ok) redirect("/employee/messages");

  const admin = createServiceClient();

  // La mission doit appartenir au coursier connecté.
  const { data: delivery } = await admin
    .from("deliveries")
    .select("id, order:orders(merchant_id)")
    .eq("id", deliveryId)
    .eq("delivery_employee_id", auth.employeeId)
    .maybeSingle();

  const order = Array.isArray(delivery?.order) ? delivery?.order[0] : delivery?.order;
  const merchantId = (order as { merchant_id?: string } | null | undefined)?.merchant_id;
  if (!delivery || !merchantId) redirect("/employee/messages");

  const { data: existing } = await admin
    .from("express_conversations")
    .select("id")
    .eq("merchant_id", merchantId)
    .eq("employee_id", auth.employeeId)
    .eq("delivery_id", deliveryId)
    .eq("kind", "merchant")
    .maybeSingle();
  if (existing?.id) redirect(`/employee/messages/${existing.id}`);

  const { data: created } = await admin
    .from("express_conversations")
    .insert({ merchant_id: merchantId, employee_id: auth.employeeId, delivery_id: deliveryId, kind: "merchant" })
    .select("id")
    .maybeSingle();

  redirect(created?.id ? `/employee/messages/${created.id}` : "/employee/messages");
}

/* ─────────────────────────────────────────────────────────────
   Paiement à la livraison (COD) : lien de paiement des produits
   ───────────────────────────────────────────────────────────── */

/**
 * (Re)demande le lien de paiement COD d'une mission. Le lien est normalement
 * déjà remis avec la mission (`Mission.codPaymentUrl`) dès qu'elle est
 * attribuée ; cette action sert de repli quand il n'a pas pu être construit
 * (configuration Biolink absente) ou pour le rafraîchir. Mêmes règles que
 * l'affichage (cod-link.ts) : mission du coursier, COD non encore réglée.
 */
export async function getCodPaymentLink(
  deliveryId: string
): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const auth = await requireEmployee();
  if (!auth.ok) return { ok: false, error: "forbidden" };
  if (!deliveryId) return { ok: false, error: "Mission introuvable." };

  try {
    const admin = createServiceClient();
    const { data: delivery, error } = await admin
      .from("deliveries")
      .select(          "id, status, order:orders(id, biolink_order_id, payment_method, payment_status, payment_reference)"
      )
      .eq("id", deliveryId)
      .eq("delivery_employee_id", auth.employeeId)
      .maybeSingle();
    if (error) return { ok: false, error: "Lecture impossible." };
    if (!delivery || !["assigned", "delivered"].includes(delivery.status)) {
      return { ok: false, error: "Mission introuvable ou terminée." };
    }
    const order = Array.isArray(delivery.order) ? delivery.order[0] : delivery.order;
    const orderRow = order as {
      biolink_order_id?: string | null;
      payment_method?: string | null;
      payment_status?: string | null;
      payment_reference?: string | null;
    } | null | undefined;
    const isCod =
      orderRow?.payment_method === "cash_on_delivery" ||
      orderRow?.payment_status === "cash_on_delivery" ||
      orderRow?.payment_status === "cash_on_delivery_paid_online";
    if (!isCod) {
      return { ok: false, error: "Cette commande n'est pas un paiement à la livraison." };
    }
    if (orderRow?.payment_reference) {
      return { ok: false, error: "Cette commande n'attend plus de paiement par lien." };
    }

    const url = buildCodPaymentUrl(orderRow?.biolink_order_id, {
      baseUrl: process.env.BIOLINK_APP_URL,
      production: process.env.NODE_ENV === "production",
    });
    if (!url) {
      console.error("[getCodPaymentLink] BIOLINK_APP_URL manquante ou invalide (HTTPS requis en production)");
      return { ok: false, error: "Le lien de paiement est momentanément indisponible." };
    }
    return { ok: true, url };
  } catch {
    return { ok: false, error: "Le lien de paiement est momentanément indisponible." };
  }
}

/* ─────────────────────────────────────────────────────────────
   Paiement à la livraison (COD) : remise des espèces au marchand
   ───────────────────────────────────────────────────────────── */

/**
 * Enregistre la remise physique des espèces produits au marchand par le coursier.
 * Clôture le suivi de paiement de la commande COD.
 */
export async function remitMerchantCash(deliveryId: string): Promise<ActionResult> {
  const auth = await requireEmployee();
  if (!auth.ok) return { ok: false, error: "forbidden" };
  if (!deliveryId) return { ok: false, error: "Mission introuvable." };

  try {
    const admin = createServiceClient();
    const { data: delivery, error } = await admin
      .from("deliveries")
      .select(
        "id, status, merchant_cash_collected, merchant_cash_remitted_at, merchant_cash_amount, order:orders(id, biolink_order_id, payment_method, payment_status, payment_reference, merchant_id)"
      )
      .eq("id", deliveryId)
      .eq("delivery_employee_id", auth.employeeId)
      .maybeSingle();

    if (error || !delivery) {
      if (EMPLOYEE_DEMO_FALLBACK) return { ok: true };
      return { ok: false, error: "Mission introuvable." };
    }

    if (delivery.status !== "delivered") {
      return { ok: false, error: "La commande doit être livrée avant d'enregistrer la remise." };
    }
    if (delivery.merchant_cash_remitted_at) {
      return { ok: true }; // Idempotent
    }

    // Un lien déjà payé clôture les produits : aucune remise d'espèces ne doit
    // être enregistrée en plus (BR-24, un seul paiement).
    const orderRow = Array.isArray(delivery.order) ? delivery.order[0] : delivery.order;
    const paidByLink =
      orderRow?.payment_status === "cash_on_delivery_paid_online" ||
      (Boolean(orderRow?.payment_reference) &&
        !orderRow!.payment_reference!.startsWith("CASH-REMITTED-"));
    if (paidByLink) {
      return {
        ok: false,
        error: "Les produits ont déjà été réglés par lien. Aucune remise d'espèces n'est attendue.",
      };
    }

    if (!delivery.merchant_cash_collected) {
      return { ok: false, error: "Les espèces n'ont pas encore été encaissées auprès du client." };
    }

    const nowIso = new Date().toISOString();
    const { error: updateError } = await admin
      .from("deliveries")
      .update({
        merchant_cash_remitted_at: nowIso,
        merchant_cash_remitted_by: auth.userId,
        payment_release_state: "released",
      })
      .eq("id", deliveryId)
      .eq("delivery_employee_id", auth.employeeId);

    if (updateError) {
      return { ok: false, error: "Impossible d'enregistrer la remise des espèces." };
    }

    // Mettre à jour la table d'audit merchant_cash_settlements
    await admin
      .from("merchant_cash_settlements")
      .update({
        status: "remitted",
        remitted_at: nowIso,
      })
      .eq("delivery_id", deliveryId)
      .eq("status", "pending_remittance");

    revalidateEmployee();
    return { ok: true };
  } catch {
    if (EMPLOYEE_DEMO_FALLBACK) return { ok: true };
    return { ok: false, error: "Enregistrement de la remise impossible." };
  }
}

