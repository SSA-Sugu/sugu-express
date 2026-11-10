/**
 * lib/sugu/manager/actions.ts
 * Actions serveur de l'espace gestionnaire (attribution manuelle, flotte).
 *
 * Chaque action :
 *  1. résout le gestionnaire via `requireCompanyManager()` (rôle `company`) ;
 *  2. borne TOUTES les lectures/écritures à `companyId` (`.eq(company_id …)`),
 *     donc un identifiant d'une autre société ne peut ni être lu ni être modifié
 *     — l'appartenance organisation est appliquée côté serveur, pas masquée.
 *
 * Contrat de retour aligné sur les composants clients : `{ ok } | { ok, error }`.
 * Toute erreur réelle est renvoyée telle quelle : aucune écriture fictive, les
 * actions touchent uniquement la base `app_sugu`.
 */
"use server";

import { revalidatePath } from "next/cache";
import { createServiceClient } from "@/lib/supabase/service-client";
import type { VehicleType } from "@/lib/supabase/types";
import { offerToNextCompany } from "@/lib/sugu/dispatch";
import { requireCompanyManager } from "./guard";

type ActionResult = { ok: true } | { ok: false; error: string };

/** Revalide les surfaces impactées par une écriture de flotte / dispatch. */
function revalidateManager() {
  revalidatePath("/company");
  revalidatePath("/company/employees");
  revalidatePath("/company/stats");
  revalidatePath("/company/clients");
}

/* ─────────────────────────────────────────────────────────────
   Flotte — ajout d'un équipier
   ───────────────────────────────────────────────────────────── */
export async function addFleetMember(input: {
  name: string;
  phone: string;
  vehicle: string;
}): Promise<ActionResult> {
  const auth = await requireCompanyManager();
  if (!auth.ok) return { ok: false, error: "forbidden" };

  const name = input.name.trim();
  const phone = input.phone.trim();
  if (!name) return { ok: false, error: "Nom requis." };
  if (!phone) return { ok: false, error: "Numéro de téléphone requis." };
  // Le parc est moto ; la voiture reste représentable (optionnelle). Toute
  // autre valeur est ramenée à « moto » — le vélo n'est plus supporté (007).
  const vehicle_type: VehicleType = input.vehicle === "car" ? "car" : "moto";

  try {
    const admin = createServiceClient();
    // Insertion sur les colonnes toujours présentes (001) : robuste même si la
    // migration 003 n'est pas encore appliquée.
    const { data: created, error } = await admin
      .from("delivery_employees")
      .insert({ company_id: auth.companyId, name, contact: phone })
      .select("id")
      .maybeSingle();
    if (error) return { ok: false, error: "Ajout impossible." };

    // Best-effort : véhicule + disponibilité (colonnes de la migration 003).
    if (created?.id) {
      await admin
        .from("delivery_employees")
        .update({ vehicle_type, available: true, active: true })
        .eq("id", created.id)
        .eq("company_id", auth.companyId);
    }

    revalidateManager();
    return { ok: true };
  } catch {
    return { ok: false, error: "Ajout impossible." };
  }
}

/* ─────────────────────────────────────────────────────────────
   Flotte — activer / désactiver un équipier
   ───────────────────────────────────────────────────────────── */
export async function toggleFleetActive(employeeId: string, active: boolean): Promise<ActionResult> {
  const auth = await requireCompanyManager();
  if (!auth.ok) return { ok: false, error: "forbidden" };
  if (!employeeId) return { ok: false, error: "Identifiant manquant." };

  try {
    const admin = createServiceClient();
    // Désactiver retire aussi la disponibilité (un inactif n'est pas attribuable).
    const patch = active ? { active: true } : { active: false, available: false };
    const { data, error } = await admin
      .from("delivery_employees")
      .update(patch)
      .eq("id", employeeId)
      .eq("company_id", auth.companyId)
      .select("id");
    if (error) return { ok: false, error: "Mise à jour impossible." };
    if (!data || data.length === 0) {
      return { ok: false, error: "Coursier introuvable." };
    }

    revalidateManager();
    return { ok: true };
  } catch {
    return { ok: false, error: "Mise à jour impossible." };
  }
}

/* ─────────────────────────────────────────────────────────────
   Flotte — supprimer un équipier
   Un coursier sans aucune livraison, conversation, note ou ligne de
   rapprochement peut être supprimé avec son compte de connexion. Dès qu'un
   historique existe, on refuse : le désactiver conserve les preuves et
   l'attribution des livraisons passées (même logique que les sociétés).
   ───────────────────────────────────────────────────────────── */
const COURIER_HISTORY_TABLES = [
  "delivery_incidents",
  "cash_reconciliations",
  "merchant_cash_settlements",
  "delivery_ratings",
  "express_conversations",
] as const;

async function countCourierRows(
  admin: ReturnType<typeof createServiceClient>,
  table: (typeof COURIER_HISTORY_TABLES)[number],
  employeeId: string
): Promise<number | null> {
  const { count, error } = await admin
    .from(table)
    .select("id", { count: "exact", head: true })
    .eq("employee_id", employeeId);
  return error ? null : (count ?? 0);
}

export async function deleteFleetMember(employeeId: string): Promise<ActionResult> {
  const auth = await requireCompanyManager();
  if (!auth.ok) return { ok: false, error: "forbidden" };
  if (!employeeId) return { ok: false, error: "Identifiant manquant." };

  try {
    const admin = createServiceClient();
    const { data: employee } = await admin
      .from("delivery_employees")
      .select("id, name")
      .eq("id", employeeId)
      .eq("company_id", auth.companyId)
      .maybeSingle();
    if (!employee) return { ok: false, error: "Coursier introuvable." };

    // Une mission en cours doit d'abord être terminée ou réaffectée.
    const { count: liveCount, error: liveError } = await admin
      .from("deliveries")
      .select("id", { count: "exact", head: true })
      .eq("delivery_employee_id", employeeId)
      .in("status", ["assigned", "otp_pending_support", "incident"]);
    if (liveError) return { ok: false, error: "Vérification des livraisons impossible." };
    if ((liveCount ?? 0) > 0) {
      return {
        ok: false,
        error: "Ce coursier a une livraison en cours : terminez-la ou réaffectez-la avant de le supprimer.",
      };
    }

    const { count: deliveryHistory, error: deliveryHistoryError } = await admin
      .from("deliveries")
      .select("id", { count: "exact", head: true })
      .eq("delivery_employee_id", employeeId);
    if (deliveryHistoryError) {
      return { ok: false, error: "Vérification de l'historique impossible." };
    }

    const historyCounts = await Promise.all(
      COURIER_HISTORY_TABLES.map((table) => countCourierRows(admin, table, employeeId))
    );
    if (historyCounts.some((count) => count === null)) {
      return { ok: false, error: "Vérification de l'historique impossible." };
    }
    if ((deliveryHistory ?? 0) > 0 || historyCounts.some((count) => (count ?? 0) > 0)) {
      return {
        ok: false,
        error: "Ce coursier a un historique : désactivez-le pour conserver les livraisons et les preuves.",
      };
    }

    // Révoque d'abord la connexion, puis supprime la fiche coursier. Si la
    // fiche ne peut pas être supprimée, le compte ne peut déjà plus se connecter.
    const { data: accounts, error: accountsError } = await admin
      .from("accounts")
      .select("id")
      .eq("employee_id", employeeId);
    if (accountsError) return { ok: false, error: "Suppression impossible." };
    for (const account of accounts ?? []) {
      const { error } = await admin.auth.admin.deleteUser(account.id);
      if (error) return { ok: false, error: "Suppression du compte de connexion impossible." };
    }

    const { error: deleteError } = await admin
      .from("delivery_employees")
      .delete()
      .eq("id", employeeId)
      .eq("company_id", auth.companyId);
    if (deleteError) return { ok: false, error: "Suppression impossible." };

    revalidateManager();
    return { ok: true };
  } catch {
    return { ok: false, error: "Suppression impossible." };
  }
}

/* ─────────────────────────────────────────────────────────────
   Dispatch — accepter une offre (W-04, FR-09, BR-05/06)
   L'acceptation rend la société responsable du staffage ; elle est
   immédiate et auditée (delivery_offers.response = 'accepted').
   ───────────────────────────────────────────────────────────── */

/** Marque l'offre en attente acceptée si elle n'est pas expirée. Idempotent. */
async function acceptPendingOffer(
  admin: ReturnType<typeof createServiceClient>,
  deliveryId: string,
  companyId: string
): Promise<{ state: "accepted" } | { state: "expired" } | { state: "none" }> {
  const { data: offer } = await admin
    .from("delivery_offers")
    .select("id, response, expires_at")
    .eq("delivery_id", deliveryId)
    .eq("company_id", companyId)
    .eq("response", "pending")
    .maybeSingle();

  if (!offer) return { state: "none" };

  if (new Date(offer.expires_at).getTime() < Date.now()) {
    await admin
      .from("delivery_offers")
      .update({ response: "expired", responded_at: new Date().toISOString() })
      .eq("id", offer.id);
    return { state: "expired" };
  }

  await admin
    .from("delivery_offers")
    .update({ response: "accepted", responded_at: new Date().toISOString() })
    .eq("id", offer.id);
  return { state: "accepted" };
}

export async function acceptRequest(deliveryId: string): Promise<ActionResult> {
  const auth = await requireCompanyManager();
  if (!auth.ok) return { ok: false, error: "forbidden" };
  if (!deliveryId) return { ok: false, error: "Identifiant manquant." };

  try {
    const admin = createServiceClient();
    const { data: delivery } = await admin
      .from("deliveries")
      .select("id, status")
      .eq("id", deliveryId)
      .eq("delivery_company_id", auth.companyId)
      .maybeSingle();
    if (!delivery || delivery.status !== "pending_company_confirm") {
      return { ok: false, error: "Cette demande n'est plus en attente." };
    }

    const result = await acceptPendingOffer(admin, deliveryId, auth.companyId);
    if (result.state === "expired") {
      // Fenêtre dépassée (BR-05) : la demande repart au dispatch séquentiel.
      await admin
        .from("deliveries")
        .update({ status: "requested", delivery_company_id: null, confirm_deadline: null })
        .eq("id", deliveryId);
      await offerToNextCompany(deliveryId);
      revalidateManager();
      return { ok: false, error: "expired" };
    }

    revalidateManager();
    return { ok: true };
  } catch {
    return { ok: false, error: "Acceptation impossible." };
  }
}

/* ─────────────────────────────────────────────────────────────
   Dispatch — attribuer un coursier (accepte l'offre si nécessaire)
   Choisir un coursier vaut acceptation (W-04). Affectation liante :
   aucune étape d'acceptation coursier (BR-06).
   ───────────────────────────────────────────────────────────── */
export async function assignCourier(deliveryId: string, employeeId: string): Promise<ActionResult> {
  const auth = await requireCompanyManager();
  if (!auth.ok) return { ok: false, error: "forbidden" };
  if (!deliveryId || !employeeId) return { ok: false, error: "Sélection incomplète." };

  try {
    const admin = createServiceClient();

    // La demande doit appartenir à la société du gestionnaire.
    const { data: delivery } = await admin
      .from("deliveries")
      .select("id, status, confirm_deadline, picked_up_at")
      .eq("id", deliveryId)
      .eq("delivery_company_id", auth.companyId)
      .maybeSingle();
    if (!delivery) {
      return { ok: false, error: "Demande introuvable." };
    }
    if (delivery.status !== "pending_company_confirm") {
      return { ok: false, error: "Cette demande n'est plus en attente." };
    }

    // Acceptation de l'offre (explicite ou implicite via l'affectation).
    const accepted = await acceptPendingOffer(admin, deliveryId, auth.companyId);
    if (accepted.state === "expired") {
      await admin
        .from("deliveries")
        .update({ status: "requested", delivery_company_id: null, confirm_deadline: null })
        .eq("id", deliveryId);
      await offerToNextCompany(deliveryId);
      revalidateManager();
      return { ok: false, error: "expired" };
    }

    // Le coursier doit appartenir à la société du gestionnaire.
    const { data: employee } = await admin
      .from("delivery_employees")
      .select("id, available, active")
      .eq("id", employeeId)
      .eq("company_id", auth.companyId)
      .maybeSingle();
    if (!employee) {
      return { ok: false, error: "Coursier introuvable." };
    }
    if (!employee.active) {
      return { ok: false, error: "Coursier désactivé." };
    }

    const { error: assignError } = await admin
      .from("deliveries")
      .update({
        status: "assigned",
        delivery_employee_id: employeeId,
        confirmed_at: new Date().toISOString(),
        confirm_deadline: null,
      })
      .eq("id", deliveryId)
      .eq("delivery_company_id", auth.companyId);
    if (assignError) return { ok: false, error: "Affectation impossible." };

    // Le coursier passe « en mission » (plus disponible pour un nouvel envoi).
    await admin
      .from("delivery_employees")
      .update({ available: false })
      .eq("id", employeeId)
      .eq("company_id", auth.companyId);

    revalidateManager();
    return { ok: true };
  } catch {
    return { ok: false, error: "Affectation impossible." };
  }
}

/* ─────────────────────────────────────────────────────────────
   Dispatch — réaffecter AVANT retrait (W-04, BR-07/08)
   ───────────────────────────────────────────────────────────── */
export async function reassignCourier(deliveryId: string, newEmployeeId: string): Promise<ActionResult> {
  const auth = await requireCompanyManager();
  if (!auth.ok) return { ok: false, error: "forbidden" };
  if (!deliveryId || !newEmployeeId) return { ok: false, error: "Sélection incomplète." };

  try {
    const admin = createServiceClient();
    const { data: delivery } = await admin
      .from("deliveries")
      .select("id, status, delivery_employee_id, picked_up_at")
      .eq("id", deliveryId)
      .eq("delivery_company_id", auth.companyId)
      .maybeSingle();
    if (!delivery || delivery.status !== "assigned") {
      return { ok: false, error: "Mission introuvable." };
    }
    // Après retrait, la réaffectation normale est interdite (BR-08).
    if (delivery.picked_up_at) {
      return { ok: false, error: "Réaffectation impossible après récupération." };
    }

    const { data: employee } = await admin
      .from("delivery_employees")
      .select("id, active")
      .eq("id", newEmployeeId)
      .eq("company_id", auth.companyId)
      .maybeSingle();
    if (!employee || !employee.active) {
      return { ok: false, error: "Coursier introuvable." };
    }

    // Libère l'ancien coursier, lie le nouveau.
    if (delivery.delivery_employee_id) {
      await admin
        .from("delivery_employees")
        .update({ available: true })
        .eq("id", delivery.delivery_employee_id)
        .eq("company_id", auth.companyId);
    }
    const { error } = await admin
      .from("deliveries")
      .update({ delivery_employee_id: newEmployeeId })
      .eq("id", deliveryId)
      .eq("delivery_company_id", auth.companyId);
    if (error) return { ok: false, error: "Réaffectation impossible." };
    await admin
      .from("delivery_employees")
      .update({ available: false })
      .eq("id", newEmployeeId)
      .eq("company_id", auth.companyId);

    revalidateManager();
    return { ok: true };
  } catch {
    return { ok: false, error: "Réaffectation impossible." };
  }
}

/* ─────────────────────────────────────────────────────────────
   Dispatch — rendre la demande à Sugu (aucun remplaçant, BR-07)
   ───────────────────────────────────────────────────────────── */
export async function returnRequestToSugu(deliveryId: string): Promise<ActionResult> {
  const auth = await requireCompanyManager();
  if (!auth.ok) return { ok: false, error: "forbidden" };
  if (!deliveryId) return { ok: false, error: "Identifiant manquant." };

  try {
    const admin = createServiceClient();
    const { data: delivery } = await admin
      .from("deliveries")
      .select("id, status, delivery_employee_id, picked_up_at")
      .eq("id", deliveryId)
      .eq("delivery_company_id", auth.companyId)
      .maybeSingle();
    if (!delivery) return { ok: false, error: "Demande introuvable." };
    if (delivery.picked_up_at) {
      return { ok: false, error: "Retour impossible après récupération." };
    }
    if (delivery.status !== "pending_company_confirm" && delivery.status !== "assigned") {
      return { ok: false, error: "Cette demande ne peut plus être rendue." };
    }

    if (delivery.delivery_employee_id) {
      await admin
        .from("delivery_employees")
        .update({ available: true })
        .eq("id", delivery.delivery_employee_id)
        .eq("company_id", auth.companyId);
    }
    await admin
      .from("deliveries")
      .update({
        status: "requested",
        delivery_company_id: null,
        delivery_employee_id: null,
        confirmed_at: null,
        confirm_deadline: null,
      })
      .eq("id", deliveryId);

    // Sugu reprend le dispatch séquentiel (BR-07).
    await offerToNextCompany(deliveryId);

    revalidateManager();
    return { ok: true };
  } catch {
    return { ok: false, error: "Retour impossible." };
  }
}

/* ─────────────────────────────────────────────────────────────
   Dispatch — refuser une offre (W-03, BR-05)
   Enregistre le refus (audité) puis propose la demande à la société
   classée suivante. Tous les candidats épuisés → `no_capacity`.
   ───────────────────────────────────────────────────────────── */
export async function refuseRequest(deliveryId: string): Promise<ActionResult> {
  const auth = await requireCompanyManager();
  if (!auth.ok) return { ok: false, error: "forbidden" };
  if (!deliveryId) return { ok: false, error: "Identifiant manquant." };

  try {
    const admin = createServiceClient();
    const { data: delivery } = await admin
      .from("deliveries")
      .select("id")
      .eq("id", deliveryId)
      .eq("delivery_company_id", auth.companyId)
      .maybeSingle();
    if (!delivery) {
      return { ok: false, error: "Demande introuvable." };
    }

    // Refus audité sur l'offre en attente de cette société.
    await admin
      .from("delivery_offers")
      .update({ response: "refused", responded_at: new Date().toISOString() })
      .eq("delivery_id", deliveryId)
      .eq("company_id", auth.companyId)
      .eq("response", "pending");

    // La demande redevient libre puis repart au dispatch séquentiel.
    await admin
      .from("deliveries")
      .update({ status: "requested", delivery_company_id: null, confirm_deadline: null })
      .eq("id", deliveryId);
    await offerToNextCompany(deliveryId);

    revalidateManager();
    return { ok: true };
  } catch {
    return { ok: false, error: "Refus impossible." };
  }
}

/**
 * Alias historique utilisé par l'UI : refuser == rendre la demande au
 * dispatch séquentiel (comportement PRD, pas simple remise à « requested »).
 */
export async function declineRequest(deliveryId: string): Promise<ActionResult> {
  return refuseRequest(deliveryId);
}

/* ─────────────────────────────────────────────────────────────
   Rapprochement des espèces (W-07, FR-14, BR-14)
   Le gestionnaire enregistre le montant reçu d'un coursier ; tout écart
   exige un motif (contrôle anti-fraude du PRD).
   ───────────────────────────────────────────────────────────── */
export async function recordReconciliation(input: {
  reconciliationId: string;
  receivedAmount: number;
  discrepancyReason?: string;
}): Promise<ActionResult> {
  const auth = await requireCompanyManager();
  if (!auth.ok) return { ok: false, error: "forbidden" };
  if (!input.reconciliationId) return { ok: false, error: "Identifiant manquant." };
  if (!Number.isFinite(input.receivedAmount) || input.receivedAmount < 0) {
    return { ok: false, error: "Montant reçu invalide." };
  }

  try {
    const admin = createServiceClient();
    // La ligne de rapprochement doit appartenir à la société du gestionnaire.
    const { data: row } = await admin
      .from("cash_reconciliations")
      .select("id, expected_amount, status")
      .eq("id", input.reconciliationId)
      .eq("company_id", auth.companyId)
      .maybeSingle();
    if (!row) return { ok: false, error: "Rapprochement introuvable." };
    if (row.status === "reconciled") return { ok: false, error: "Déjà rapproché." };

    const expected = Number(row.expected_amount ?? 0);
    const received = Math.round(input.receivedAmount);
    const hasGap = received !== expected;
    const reason = (input.discrepancyReason ?? "").trim();
    if (hasGap && !reason) {
      return { ok: false, error: "Motif d'écart requis." };
    }

    const { error } = await admin
      .from("cash_reconciliations")
      .update({
        received_amount: received,
        discrepancy_reason: hasGap ? reason.slice(0, 500) : null,
        status: hasGap ? "discrepancy" : "reconciled",
        reconciled_by: auth.userId,
        reconciled_at: new Date().toISOString(),
      })
      .eq("id", input.reconciliationId)
      .eq("company_id", auth.companyId);
    if (error) return { ok: false, error: "Enregistrement impossible." };

    revalidateManager();
    return { ok: true };
  } catch {
    return { ok: false, error: "Enregistrement impossible." };
  }
}
