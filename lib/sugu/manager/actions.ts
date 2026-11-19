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

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service-client";
import type { VehicleType } from "@/lib/supabase/types";
import { offerToNextCompany } from "@/lib/sugu/dispatch";
import {
  createAuthUser,
  deleteAuthUsers,
  generateTemporaryPassword,
  getAuthEmail,
  isValidEmail,
  normalizeEmail,
  setAuthBanned,
  setAuthPassword,
} from "@/lib/sugu/support/accounts";
import { formatPhoneDisplay, normalizePhone } from "@/lib/sugu/support/whatsapp";
import type { IssuedCredentials } from "@/lib/sugu/support/types";
import { courierAuthEmail, isInternalCourierEmail } from "@/lib/auth/courier-email";
import { requireCompanyManager } from "./guard";

type ActionResult = { ok: true } | { ok: false; error: string };
type SettingsState =
  | { ok: true; message: string }
  | { ok: false; error: string }
  | null;
type CredentialsResult =
  | { ok: true; credentials: IssuedCredentials }
  | { ok: false; error: string };
type Admin = ReturnType<typeof createServiceClient>;
type ProvisionResult = { ok: true; userId: string } | { ok: false; error: string };

/** Livraisons « vivantes » : un coursier qui en a une ne peut pas être désactivé. */
const LIVE_DELIVERY_STATUSES = ["assigned", "otp_pending_support", "incident"] as const;

/** URL de connexion remise avec les identifiants (modifiable avant envoi). */
async function resolveLoginUrl(): Promise<string> {
  const configured = process.env.NEXT_PUBLIC_SUGU_EXPRESS_URL?.trim().replace(/\/+$/, "");
  if (configured) return `${configured}/login`;
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  if (!host) return "/login";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}/login`;
}

/**
 * Crée le compte de connexion d'un coursier : `auth.users` puis la ligne
 * `app_sugu.accounts` (rôle `employee`). En cas d'échec de la liaison, le
 * compte Auth est supprimé pour ne laisser aucun identifiant orphelin.
 */
async function createCourierAccount(
  admin: Admin,
  input: {
    employeeId: string;
    companyId: string;
    name: string;
    authEmail: string;
    password: string;
  }
): Promise<ProvisionResult> {
  const user = await createAuthUser(admin, {
    email: input.authEmail,
    password: input.password,
    displayName: input.name,
    requirePasswordSetup: true,
  });
  if (!user.ok) return { ok: false, error: user.error };

  const { error } = await admin.from("accounts").insert({
    id: user.userId,
    role: "employee",
    company_id: input.companyId,
    merchant_id: null,
    employee_id: input.employeeId,
  });
  if (error) {
    await deleteAuthUsers(admin, [user.userId]);
    return { ok: false, error: "Liaison du compte coursier impossible." };
  }

  return { ok: true, userId: user.userId };
}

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
  /** Facultatif : le coursier se connecte d'abord avec son téléphone. */
  email?: string;
}): Promise<CredentialsResult> {
  const auth = await requireCompanyManager();
  if (!auth.ok) return { ok: false, error: "forbidden" };

  const name = input.name.trim();
  const phone = normalizePhone(input.phone);
  const email = normalizeEmail(input.email ?? "");
  if (!name) return { ok: false, error: "Nom requis." };
  if (!phone) return { ok: false, error: "Numéro de téléphone invalide (ex. 70 12 34 56)." };
  if (email && !isValidEmail(email)) return { ok: false, error: "Email invalide." };
  // Le parc est moto ; la voiture reste représentable (optionnelle). Toute
  // autre valeur est ramenée à « moto » — le vélo n'est plus supporté (007).
  const vehicle_type: VehicleType = input.vehicle === "car" ? "car" : "moto";

  const admin = createServiceClient();
  let employeeId: string | null = null;
  let userId: string | null = null;

  try {
    // Un numéro = un compte à l'échelle de Sugu Express : c'est l'identifiant
    // de connexion, il ne peut donc pas désigner deux coursiers.
    const { data: existingPhones, error: phonesError } = await admin
      .from("delivery_employees")
      .select("contact")
      .not("contact", "is", null);
    if (phonesError) return { ok: false, error: "Ajout impossible." };
    const duplicate = (existingPhones ?? []).some(
      (row) => normalizePhone(row.contact) === phone
    );
    if (duplicate) {
      return {
        ok: false,
        error:
          "Ce numéro est déjà utilisé par un autre coursier Sugu Express. Utilisez un autre numéro, ou connectez le coursier avec son email.",
      };
    }

    const { data: company } = await admin
      .from("delivery_companies")
      .select("name")
      .eq("id", auth.companyId)
      .maybeSingle();
    const companyName = company?.name?.trim() || "Sugu Express";

    // Insertion sur les colonnes toujours présentes (001) : robuste même si la
    // migration 003 n'est pas encore appliquée.
    const { data: created, error } = await admin
      .from("delivery_employees")
      .insert({ company_id: auth.companyId, name, contact: formatPhoneDisplay(phone) })
      .select("id")
      .maybeSingle();
    if (error || !created?.id) return { ok: false, error: "Ajout impossible." };
    employeeId = created.id;

    // Best-effort : véhicule + disponibilité (colonnes de la migration 003).
    await admin
      .from("delivery_employees")
      .update({ vehicle_type, available: true, active: true })
      .eq("id", created.id)
      .eq("company_id", auth.companyId);

    // Compte de connexion : même mécanisme que les comptes société / support
    // (auth.users + app_sugu.accounts), avec mot de passe temporaire imposé à
    // la première connexion.
    const password = generateTemporaryPassword();
    const provisioned = await createCourierAccount(admin, {
      employeeId: created.id,
      companyId: auth.companyId,
      name,
      authEmail: email || courierAuthEmail(created.id),
      password,
    });
    if (!provisioned.ok) {
      // Aucune fiche coursier sans identifiant utilisable.
      await admin.from("delivery_employees").delete().eq("id", created.id);
      employeeId = null;
      return provisioned;
    }
    userId = provisioned.userId;

    revalidateManager();
    return {
      ok: true,
      credentials: {
        label: companyName,
        recipientName: name,
        recipientPhone: phone,
        email: email || null,
        loginIdentifier: formatPhoneDisplay(phone),
        password,
        loginUrl: await resolveLoginUrl(),
        kind: "courier",
      },
    };
  } catch {
    // Aucun compte ni fiche orphelin après un échec.
    if (userId) await deleteAuthUsers(admin, [userId]);
    if (employeeId) {
      await admin.from("delivery_employees").delete().eq("id", employeeId);
    }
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

    // Une mission vivante doit d'abord être terminée ou réaffectée : la
    // désactivation ne peut pas couper un coursier en pleine course.
    if (!active) {
      const { count, error } = await admin
        .from("deliveries")
        .select("id", { count: "exact", head: true })
        .eq("delivery_employee_id", employeeId)
        .eq("delivery_company_id", auth.companyId)
        .in("status", LIVE_DELIVERY_STATUSES);
      if (error) return { ok: false, error: "Vérification des missions impossible." };
      if ((count ?? 0) > 0) {
        return {
          ok: false,
          error:
            "Ce coursier a une mission en cours : terminez-la ou réaffectez-la avant de le désactiver.",
        };
      }
    }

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

    // Un coursier désactivé ne doit plus pouvoir se connecter ; le réactiver
    // rétablit son accès. Un échec ici est signalé : un coursier « inactif »
    // qui conserve son accès serait un faux sentiment de sécurité.
    const { data: accounts, error: accountsError } = await admin
      .from("accounts")
      .select("id")
      .eq("employee_id", employeeId);
    if (accountsError) {
      revalidateManager();
      return {
        ok: false,
        error: active
          ? "Coursier réactivé, mais rétablissement de l'accès impossible. Réessayez."
          : "Coursier désactivé, mais révocation de l'accès impossible. Réessayez.",
      };
    }
    if (accounts && accounts.length > 0) {
      const applied = await setAuthBanned(
        admin,
        accounts.map((row) => row.id),
        !active
      );
      if (applied !== accounts.length) {
        revalidateManager();
        return {
          ok: false,
          error: active
            ? "Coursier réactivé, mais rétablissement de l'accès impossible. Réessayez."
            : "Coursier désactivé, mais révocation de l'accès impossible. Réessayez.",
        };
      }
    }

    revalidateManager();
    return { ok: true };
  } catch {
    return { ok: false, error: "Mise à jour impossible." };
  }
}

/* ─────────────────────────────────────────────────────────────
   Flotte — réinitialiser l'accès d'un coursier
   Le mot de passe temporaire n'est affiché qu'une fois : en cas de perte, le
   gestionnaire en génère un nouveau (même flux que la première création).
   ───────────────────────────────────────────────────────────── */
export async function resetFleetPassword(employeeId: string): Promise<CredentialsResult> {
  const auth = await requireCompanyManager();
  if (!auth.ok) return { ok: false, error: "forbidden" };
  if (!employeeId) return { ok: false, error: "Identifiant manquant." };

  try {
    const admin = createServiceClient();
    const { data: employee } = await admin
      .from("delivery_employees")
      .select("id, name, contact, active")
      .eq("id", employeeId)
      .eq("company_id", auth.companyId)
      .maybeSingle();
    if (!employee) return { ok: false, error: "Coursier introuvable." };
    // Un coursier désactivé est banni côté Auth : remettre des identifiants
    // qui ne peuvent pas se connecter serait trompeur.
    if (!employee.active) {
      return {
        ok: false,
        error: "Ce coursier est désactivé : activez-le avant de réinitialiser son accès.",
      };
    }

    const phone = normalizePhone(employee.contact);

    // Le téléphone est l'identifiant : il ne doit désigner qu'un coursier.
    if (phone) {
      const { data: samePhone } = await admin
        .from("delivery_employees")
        .select("id, contact")
        .neq("id", employeeId)
        .not("contact", "is", null);
      if ((samePhone ?? []).some((row) => normalizePhone(row.contact) === phone)) {
        return {
          ok: false,
          error:
            "Ce numéro est aussi utilisé par un autre coursier : corrigez le numéro avant de réinitialiser l'accès.",
        };
      }
    }

    const { data: account } = await admin
      .from("accounts")
      .select("id")
      .eq("employee_id", employeeId)
      .eq("role", "employee")
      .limit(1)
      .maybeSingle();

    const password = generateTemporaryPassword();
    let email: string | null = null;

    if (!account) {
      // Coursier créé avant l'ouverture des accès : on crée son compte de
      // connexion à la demande (même mécanisme que `addFleetMember`). Le
      // téléphone reste obligatoire pour créer un identifiant.
      if (!phone) {
        return {
          ok: false,
          error: "Numéro de téléphone manquant ou invalide : corrigez la fiche du coursier d'abord.",
        };
      }

      const provisioned = await createCourierAccount(admin, {
        employeeId,
        companyId: auth.companyId,
        name: employee.name,
        authEmail: courierAuthEmail(employeeId),
        password,
      });
      if (!provisioned.ok) return provisioned;
    } else {
      // Compte existant : le téléphone peut manquer, l'email réel suffit.
      const authEmail = await getAuthEmail(admin, account.id);
      email = authEmail && !isInternalCourierEmail(authEmail) ? authEmail : null;
      if (!phone && !email) {
        return {
          ok: false,
          error: "Aucun identifiant de connexion disponible : renseignez un téléphone ou un email.",
        };
      }
      // La fiche est active : un ancien bannissement ne doit pas rendre les
      // nouveaux identifiants inutilisables.
      if (!(await setAuthBanned(admin, [account.id], false))) {
        return { ok: false, error: "Réinitialisation impossible." };
      }
      if (!(await setAuthPassword(admin, account.id, password, { requirePasswordSetup: true }))) {
        return { ok: false, error: "Réinitialisation impossible." };
      }
    }

    const { data: company } = await admin
      .from("delivery_companies")
      .select("name")
      .eq("id", auth.companyId)
      .maybeSingle();

    revalidateManager();
    return {
      ok: true,
      credentials: {
        label: company?.name?.trim() || "Sugu Express",
        recipientName: employee.name,
        recipientPhone: phone,
        email,
        loginIdentifier: phone ? formatPhoneDisplay(phone) : (email ?? ""),
        password,
        loginUrl: await resolveLoginUrl(),
        kind: "courier",
      },
    };
  } catch {
    return { ok: false, error: "Réinitialisation impossible." };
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
   Paramètres self-service — profil, société, mot de passe
   Toutes les écritures sont bornées à `companyId`. L'email de connexion
   (`auth.users`, partagé avec Biolink) reste en lecture seule : le modifier
   ici changerait aussi l'identifiant Biolink.
   ───────────────────────────────────────────────────────────── */

/** Nom obligatoire : espaces normalisés, 2 à 80 caractères. */
function readRequiredName(
  value: FormDataEntryValue | null,
  label: string
): { ok: true; value: string } | { ok: false; error: string } {
  const name = String(value ?? "")
    .replace(/\s+/g, " ")
    .trim();
  if (name.length < 2 || name.length > 80) {
    return { ok: false, error: `${label} doit contenir entre 2 et 80 caractères.` };
  }
  return { ok: true, value: name };
}

/** Téléphone facultatif : normalisé en chiffres, `null` si le champ est vide. */
function readOptionalPhone(
  value: FormDataEntryValue | null
): { ok: true; value: string | null } | { ok: false; error: string } {
  const raw = String(value ?? "").trim();
  if (!raw) return { ok: true, value: null };
  const normalized = normalizePhone(raw);
  if (!normalized) {
    return { ok: false, error: "Numéro de téléphone invalide. Exemple : 70 12 34 56." };
  }
  return { ok: true, value: normalized };
}

/** Coordonnées personnelles du gestionnaire (nom, téléphone, email de contact). */
export async function updateManagerProfile(
  _prev: SettingsState,
  formData: FormData
): Promise<SettingsState> {
  const auth = await requireCompanyManager();
  if (!auth.ok) return { ok: false, error: "Session expirée — reconnectez-vous." };

  const name = readRequiredName(formData.get("fullName"), "Le nom");
  if (!name.ok) return name;

  const phone = readOptionalPhone(formData.get("phone"));
  if (!phone.ok) return phone;

  const email = normalizeEmail(String(formData.get("email") ?? ""));
  if (email && (!isValidEmail(email) || email.length > 120)) {
    return { ok: false, error: "Adresse email invalide." };
  }

  try {
    const admin = createServiceClient();
    const { data, error } = await admin
      .from("delivery_companies")
      .update({
        manager_name: name.value,
        manager_phone: phone.value,
        manager_email: email || null,
      })
      .eq("id", auth.companyId)
      .select("id")
      .maybeSingle();
    if (error || !data) return { ok: false, error: "Enregistrement impossible. Réessayez." };

    revalidatePath("/company/settings");
    return { ok: true, message: "Profil mis à jour." };
  } catch {
    return { ok: false, error: "Enregistrement impossible. Réessayez." };
  }
}

/** Nom et téléphone de la société, affichés dans l'espace et utilisés par le Support. */
export async function updateCompanyInfo(
  _prev: SettingsState,
  formData: FormData
): Promise<SettingsState> {
  const auth = await requireCompanyManager();
  if (!auth.ok) return { ok: false, error: "Session expirée — reconnectez-vous." };

  const name = readRequiredName(formData.get("companyName"), "Le nom de la société");
  if (!name.ok) return name;

  const contact = readOptionalPhone(formData.get("companyContact"));
  if (!contact.ok) return contact;

  try {
    const admin = createServiceClient();
    const { data, error } = await admin
      .from("delivery_companies")
      .update({ name: name.value, contact: contact.value })
      .eq("id", auth.companyId)
      .select("id")
      .maybeSingle();
    if (error || !data) return { ok: false, error: "Enregistrement impossible. Réessayez." };

    // Le nom de la société est affiché dans la coquille /company (layout).
    revalidatePath("/company", "layout");
    revalidatePath("/company/settings");
    return { ok: true, message: "Informations de la société mises à jour." };
  } catch {
    return { ok: false, error: "Enregistrement impossible. Réessayez." };
  }
}

/**
 * Changement de mot de passe self-service.
 * Le mot de passe actuel est vérifié sur un client Supabase isolé (aucun cookie
 * touché) : une session volée ne suffit donc pas à changer le mot de passe.
 */
export async function changeManagerPassword(
  _prev: SettingsState,
  formData: FormData
): Promise<SettingsState> {
  const auth = await requireCompanyManager();
  if (!auth.ok) return { ok: false, error: "Session expirée — reconnectez-vous." };

  const current = String(formData.get("currentPassword") ?? "");
  const next = String(formData.get("newPassword") ?? "");
  const confirmation = String(formData.get("confirmation") ?? "");

  if (!current) return { ok: false, error: "Saisissez votre mot de passe actuel." };
  if (next.length < 8) {
    return { ok: false, error: "Le nouveau mot de passe doit contenir au moins 8 caractères." };
  }
  if (next !== confirmation) {
    return { ok: false, error: "Les deux mots de passe ne correspondent pas." };
  }
  if (next === current) {
    return { ok: false, error: "Choisissez un mot de passe différent de l'actuel." };
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    return { ok: false, error: "Configuration Supabase manquante. Contactez le support." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user?.email) return { ok: false, error: "Session expirée — reconnectez-vous." };

  const verifier = createSupabaseClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { error: verifyError } = await verifier.auth.signInWithPassword({
    email: user.email,
    password: current,
  });
  if (verifyError) {
    if (/rate|too many/i.test(verifyError.message)) {
      return { ok: false, error: "Trop de tentatives. Patientez une minute puis réessayez." };
    }
    if (/fetch|network|invalid url|api key/i.test(verifyError.message)) {
      return { ok: false, error: "Service d'authentification injoignable. Réessayez dans un instant." };
    }
    return { ok: false, error: "Mot de passe actuel incorrect." };
  }

  const { error: updateError } = await supabase.auth.updateUser({ password: next });
  if (updateError) {
    if (
      updateError.code === "reauthentication_needed" ||
      /reauthenticat/i.test(updateError.message)
    ) {
      return { ok: false, error: "Reconnectez-vous, puis réessayez de changer le mot de passe." };
    }
    if (/different|same password/i.test(updateError.message)) {
      return { ok: false, error: "Choisissez un mot de passe différent de l'actuel." };
    }
    if (/weak|password/i.test(updateError.message)) {
      return { ok: false, error: "Mot de passe refusé. Utilisez au moins 8 caractères." };
    }
    return { ok: false, error: "Changement de mot de passe impossible. Réessayez." };
  }

  // L'API admin révoque les autres sessions sans effacer la session locale
  // (le `signOut` du client, même en scope « others », la supprime).
  let othersSignedOut = false;
  try {
    const { data: sessionData } = await supabase.auth.getSession();
    const accessToken = sessionData.session?.access_token;
    if (accessToken) {
      const { error } = await createServiceClient().auth.admin.signOut(accessToken, "others");
      othersSignedOut = !error;
    }
  } catch {
    othersSignedOut = false;
  }

  return {
    ok: true,
    message: othersSignedOut
      ? "Mot de passe modifié. Vos autres sessions ont été déconnectées."
      : "Mot de passe modifié.",
  };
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
