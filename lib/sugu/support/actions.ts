"use server";

/**
 * lib/sugu/support/actions.ts
 * Actions serveur de l'espace Support (dev). Sugu Express est une app INTERNE :
 * pas d'inscription, tout compte est ajouté par un dev ou par un gestionnaire.
 *
 * DEV PRINCIPAL uniquement (`requireSupportOwner` + matrice) :
 *   · `createCompany` — crée la société ET le compte de son gestionnaire, remet
 *     les identifiants une seule fois (W-01) ;
 *   · `setCompanyStatus` — approuver / suspendre (FR-02) ;
 *   · `updateCompany`, `resetCompanyPassword`, `deleteCompany` (supprime, ou
 *     archive si la société a un historique), `restoreCompany` ;
 *   · `addSupportAdmin`, `setSupportAdminActive`, `removeSupportAdmin`,
 *     `resetSupportAdminPassword` — équipe support ;
 *   · `updateSupportWhatsapp` — numéro WhatsApp Business unique du support.
 *
 * DEV PRINCIPAL + ADMINS SUPPORT (litiges) :
 *   · `claimIncident` / `unclaimIncident` — prise en charge du dossier ;
 *   · `addIncidentNote` — note interne dans la chronologie ;
 *   · `resolveIncident` — clôture d'un litige classique (motif obligatoire) ;
 *   · `resolveOtpIncident` — libérer ou bloquer le paiement (BR-10/13) ;
 *   · `confirmMerchantReturnReceived` — réception du retour marchand (BR-12).
 *
 * Toute action : garde serveur → matrice de permissions → écriture → entrée
 * dans le journal d'audit (acteur, objet, motif, horodatage). Le refus est
 * renvoyé au client, jamais contourné.
 */
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { createServiceClient } from "@/lib/supabase/service-client";
import { suguCommerce } from "@/lib/sugu/integrations/adapter";
import { can, type Capability } from "@/lib/sugu/permissions";
import { shortId } from "@/lib/sugu/format";
import { requireSupport, requireSupportOwner, type SupportAuth } from "./guard";
import { logAudit } from "./audit";
import {
  createAuthUser,
  deleteAuthUsers,
  generateTemporaryPassword,
  getAuthEmail,
  isValidEmail,
  normalizeEmail,
  setAuthBanned,
  setAuthPassword,
} from "./accounts";
import { normalizePhone } from "./whatsapp";
import { RESOLUTION_KIND_LABELS } from "./types";
import type { CompanyStatus, ResolutionKind } from "@/lib/supabase/types";
import type { IncidentResolution, IssuedCredentials, OtpResolution } from "./types";

type ActionResult = { ok: true } | { ok: false; error: string };
type CredentialsResult = { ok: true; credentials: IssuedCredentials } | { ok: false; error: string };
type DeleteCompanyResult =
  | { ok: true; mode: "deleted" | "archived" }
  | { ok: false; error: string };

type Admin = ReturnType<typeof createServiceClient>;
type Actor = Extract<SupportAuth, { ok: true }>;

/** Bbox Ouagadougou + Saaba — identique à `app_sugu.in_service_area` (005). */
const SERVICE_AREA = { min_lat: 12.2, min_lng: -1.75, max_lat: 12.55, max_lng: -1.25 };
const DEFAULT_ZONE_NAME = "Ouagadougou + Saaba";

/** Livraisons « vivantes » : une société qui en a ne peut être ni supprimée ni archivée. */
const LIVE_DELIVERY_STATUSES = ["pending_company_confirm", "assigned", "otp_pending_support", "incident"];

/** Revalide toute la surface Support après une écriture. */
function revalidateSupport() {
  revalidatePath("/org", "layout");
}

/** Garde + matrice, en une étape. `ownerOnly` = dev principal uniquement. */
async function authorize(
  capability: Capability,
  ownerOnly = false
): Promise<{ ok: true; auth: Actor } | { ok: false; error: string }> {
  const auth = ownerOnly ? await requireSupportOwner() : await requireSupport();
  if (!auth.ok) return { ok: false, error: "forbidden" };
  if (!can(auth.role, capability)) return { ok: false, error: "forbidden" };
  return { ok: true, auth };
}

function actorOf(auth: Actor) {
  return { userId: auth.userId, name: auth.name, role: auth.role };
}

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

/* ─────────────────────────────────────────────────────────────
   Sociétés — création par le Support (W-01, plus d'inscription)
   ───────────────────────────────────────────────────────────── */
export async function createCompany(input: {
  companyName: string;
  managerName: string;
  managerPhone: string;
  managerEmail: string;
  approveNow: boolean;
}): Promise<CredentialsResult> {
  const gate = await authorize("manage_companies", true);
  if (!gate.ok) return gate;
  const { auth } = gate;

  const companyName = (input.companyName ?? "").trim();
  const managerName = (input.managerName ?? "").trim();
  const email = normalizeEmail(input.managerEmail ?? "");
  const phone = normalizePhone(input.managerPhone);
  if (!companyName) return { ok: false, error: "Nom de la société requis." };
  if (companyName.length > 120) return { ok: false, error: "Nom de société trop long (120 caractères max)." };
  if (!managerName) return { ok: false, error: "Nom du gestionnaire requis." };
  if (!isValidEmail(email)) return { ok: false, error: "Email du gestionnaire invalide." };
  if (!phone) return { ok: false, error: "Numéro WhatsApp du gestionnaire invalide (ex. 70 12 34 56)." };

  const admin = createServiceClient();
  const password = generateTemporaryPassword();
  const user = await createAuthUser(admin, {
    email,
    password,
    displayName: managerName,
    requirePasswordSetup: true,
  });
  if (!user.ok) return { ok: false, error: user.error };

  /** Annule une création partielle : aucune société orpheline, aucun login orphelin. */
  const rollback = async (companyId: string | null) => {
    if (companyId) await admin.from("delivery_companies").delete().eq("id", companyId);
    await deleteAuthUsers(admin, [user.userId]);
  };

  try {
    const nowIso = new Date().toISOString();
    const { data: company, error: companyError } = await admin
      .from("delivery_companies")
      .insert({
        name: companyName,
        owner_id: user.userId,
        contact: phone,
        manager_name: managerName,
        manager_phone: phone,
        manager_email: email,
        created_by: auth.userId,
        status: input.approveNow ? "approved" : "pending",
        approved_at: input.approveNow ? nowIso : null,
      })
      .select("id")
      .single();
    if (companyError || !company) {
      await rollback(null);
      return { ok: false, error: "Création de la société impossible." };
    }

    const { error: accountError } = await admin.from("accounts").insert({
      id: user.userId,
      role: "company",
      company_id: company.id,
      merchant_id: null,
      employee_id: null,
    });
    if (accountError) {
      await rollback(company.id);
      return { ok: false, error: "Liaison du compte gestionnaire impossible." };
    }

    // Zone de couverture par défaut (FR-03, BR-04) : sans zone, aucune offre.
    // Le gestionnaire ou le dev pourra la restreindre ensuite.
    const { error: zoneError } = await admin
      .from("company_service_zones")
      .insert({ company_id: company.id, name: DEFAULT_ZONE_NAME, ...SERVICE_AREA });
    if (zoneError) {
      await rollback(company.id);
      return { ok: false, error: "Création de la zone de couverture impossible." };
    }

    await logAudit(admin, actorOf(auth), {
      action: "company.create",
      targetType: "company",
      targetId: company.id,
      summary: `Société « ${companyName} » créée (${input.approveNow ? "approuvée" : "en attente"}) — gestionnaire ${managerName}`,
      details: { email, approved: input.approveNow },
    });

    revalidateSupport();
    return {
      ok: true,
      credentials: {
        label: companyName,
        recipientName: managerName,
        recipientPhone: phone,
        email,
        loginIdentifier: email,
        password,
        loginUrl: await resolveLoginUrl(),
        kind: "company",
      },
    };
  } catch {
    await rollback(null);
    return { ok: false, error: "Création impossible, réessayez." };
  }
}

/* ─────────────────────────────────────────────────────────────
   Sociétés — approbation / suspension (W-01, FR-02)
   ───────────────────────────────────────────────────────────── */
export async function setCompanyStatus(companyId: string, status: CompanyStatus): Promise<ActionResult> {
  const gate = await authorize("verify_suspend_company", true);
  if (!gate.ok) return gate;
  const { auth } = gate;
  if (!companyId) return { ok: false, error: "Société introuvable." };
  if (status !== "pending" && status !== "approved" && status !== "suspended") {
    return { ok: false, error: "Statut invalide." };
  }

  try {
    const admin = createServiceClient();
    const { data: company } = await admin
      .from("delivery_companies")
      .select("id, name, archived_at")
      .eq("id", companyId)
      .maybeSingle();
    if (!company) return { ok: false, error: "Société introuvable." };
    if (company.archived_at) {
      return { ok: false, error: "Société archivée : restaurez-la avant de changer son statut." };
    }

    const nowIso = new Date().toISOString();
    const patch =
      status === "approved"
        ? { status, approved_at: nowIso, suspended_at: null }
        : status === "suspended"
          ? { status, suspended_at: nowIso }
          : { status, suspended_at: null };

    const { data, error } = await admin.from("delivery_companies").update(patch).eq("id", companyId).select("id");
    if (error) return { ok: false, error: "Mise à jour impossible." };
    if (!data || data.length === 0) return { ok: false, error: "Société introuvable." };

    const label = status === "approved" ? "approuvée" : status === "suspended" ? "suspendue" : "remise en attente";
    await logAudit(admin, actorOf(auth), {
      action: status === "approved" ? "company.approve" : status === "suspended" ? "company.suspend" : "company.pending",
      targetType: "company",
      targetId: companyId,
      summary: `Société « ${company.name} » ${label}`,
    });

    revalidateSupport();
    return { ok: true };
  } catch {
    return { ok: false, error: "Mise à jour impossible." };
  }
}

/* ─────────────────────────────────────────────────────────────
   Sociétés — modification des coordonnées
   ───────────────────────────────────────────────────────────── */
export async function updateCompany(
  companyId: string,
  input: {
    companyName: string;
    managerName: string;
    managerPhone: string;
    /** `undefined` = inchangée ; `null` = effacée ; objet = définie. */
    location?: { lat: number; lng: number } | null;
  }
): Promise<ActionResult> {
  const gate = await authorize("manage_companies", true);
  if (!gate.ok) return gate;
  const { auth } = gate;

  const companyName = (input.companyName ?? "").trim();
  const managerName = (input.managerName ?? "").trim();
  const phone = normalizePhone(input.managerPhone);
  if (!companyId) return { ok: false, error: "Société introuvable." };
  if (!companyName) return { ok: false, error: "Nom de la société requis." };
  if (!managerName) return { ok: false, error: "Nom du gestionnaire requis." };
  if (!phone) return { ok: false, error: "Numéro WhatsApp invalide (ex. 70 12 34 56)." };

  let nextLat: number | null = null;
  let nextLng: number | null = null;
  if (input.location !== undefined) {
    if (input.location === null) {
      nextLat = null;
      nextLng = null;
    } else {
      const lat = input.location.lat;
      const lng = input.location.lng;
      // Number.isFinite ne coerce pas : null, "" et les chaînes sont refusés.
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
        return { ok: false, error: "Coordonnées invalides." };
      }
      if (lat < -90 || lat > 90) {
        return { ok: false, error: "Latitude hors limites (-90 à 90)." };
      }
      if (lng < -180 || lng > 180) {
        return { ok: false, error: "Longitude hors limites (-180 à 180)." };
      }
      nextLat = Math.round(lat * 1_000_000) / 1_000_000;
      nextLng = Math.round(lng * 1_000_000) / 1_000_000;
    }
  }

  try {
    const admin = createServiceClient();
    const { data: company, error: readError } = await admin
      .from("delivery_companies")
      .select("id, archived_at, location:company_locations(lat, lng)")
      .eq("id", companyId)
      .maybeSingle();
    if (readError) {
      if (/company_locations|schema cache|does not exist/i.test(readError.message)) {
        return { ok: false, error: "Migration 017 requise : table de localisation absente." };
      }
      return { ok: false, error: "Mise à jour impossible." };
    }
    if (!company) return { ok: false, error: "Société introuvable." };
    if (company.archived_at) {
      return { ok: false, error: "Société archivée : restaurez-la d'abord." };
    }

    // La fonction SQL met à jour la société et la localisation dans la même
    // transaction : pas d'état partiel si l'une des deux écritures échoue.
    const { error } = await admin.rpc("update_company_profile", {
      p_company_id: companyId,
      p_name: companyName,
      p_manager_name: managerName,
      p_manager_phone: phone,
      p_contact: phone,
      p_location_provided: input.location !== undefined,
      p_lat: nextLat,
      p_lng: nextLng,
    });
    if (error) return { ok: false, error: "Mise à jour impossible." };

    const storedLocation = Array.isArray(company.location)
      ? company.location[0]
      : company.location;
    const before = {
      lat: storedLocation?.lat ?? null,
      lng: storedLocation?.lng ?? null,
    };
    const after =
      input.location === undefined
        ? before
        : { lat: nextLat, lng: nextLng };
    const locationChanged = before.lat !== after.lat || before.lng !== after.lng;
    let locationLabel = "";
    if (locationChanged) {
      locationLabel =
        after.lat == null || after.lng == null
          ? " — localisation effacée"
          : ` — localisation ${after.lat.toFixed(6)}, ${after.lng.toFixed(6)}`;
    }

    await logAudit(admin, actorOf(auth), {
      action: "company.update",
      targetType: "company",
      targetId: companyId,
      summary: `Société « ${companyName} » modifiée${locationLabel}`,
      details: { locationBefore: before, locationAfter: after },
    });
    revalidateSupport();
    return { ok: true };
  } catch {
    return { ok: false, error: "Mise à jour impossible." };
  }
}

/* ─────────────────────────────────────────────────────────────
   Sociétés — réinitialisation du mot de passe du gestionnaire
   ───────────────────────────────────────────────────────────── */
export async function resetCompanyPassword(companyId: string): Promise<CredentialsResult> {
  const gate = await authorize("manage_companies", true);
  if (!gate.ok) return gate;
  const { auth } = gate;
  if (!companyId) return { ok: false, error: "Société introuvable." };

  try {
    const admin = createServiceClient();
    const { data: company } = await admin
      .from("delivery_companies")
      .select("id, name, manager_name, manager_phone, contact, archived_at")
      .eq("id", companyId)
      .maybeSingle();
    if (!company) return { ok: false, error: "Société introuvable." };
    if (company.archived_at) return { ok: false, error: "Société archivée : restaurez-la d'abord." };

    const { data: account } = await admin
      .from("accounts")
      .select("id")
      .eq("company_id", companyId)
      .eq("role", "company")
      .limit(1)
      .maybeSingle();
    if (!account) return { ok: false, error: "Aucun compte gestionnaire rattaché à cette société." };

    const email = await getAuthEmail(admin, account.id);
    if (!email) return { ok: false, error: "Email du gestionnaire introuvable." };

    const password = generateTemporaryPassword();
    if (!(await setAuthPassword(admin, account.id, password, { requirePasswordSetup: true }))) {
      return { ok: false, error: "Réinitialisation impossible." };
    }

    await logAudit(admin, actorOf(auth), {
      action: "company.reset_password",
      targetType: "company",
      targetId: companyId,
      summary: `Mot de passe du gestionnaire de « ${company.name} » réinitialisé`,
    });
    revalidateSupport();
    return {
      ok: true,
      credentials: {
        label: company.name,
        recipientName: company.manager_name ?? "Gestionnaire",
        recipientPhone: company.manager_phone ?? company.contact ?? null,
        email,
        loginIdentifier: email,
        password,
        loginUrl: await resolveLoginUrl(),
        kind: "company",
      },
    };
  } catch {
    return { ok: false, error: "Réinitialisation impossible." };
  }
}

/** Identifiants de connexion d'une société : gestionnaire + tous ses coursiers. */
async function collectCompanyAuthIds(admin: Admin, companyId: string): Promise<string[]> {
  const ids = new Set<string>();
  const { data: byCompany } = await admin.from("accounts").select("id").eq("company_id", companyId);
  (byCompany ?? []).forEach((row) => ids.add(row.id));

  const { data: employees } = await admin.from("delivery_employees").select("id").eq("company_id", companyId);
  const employeeIds = (employees ?? []).map((e) => e.id);
  if (employeeIds.length > 0) {
    const { data: byEmployee } = await admin.from("accounts").select("id").in("employee_id", employeeIds);
    (byEmployee ?? []).forEach((row) => ids.add(row.id));
  }
  return [...ids];
}

/* ─────────────────────────────────────────────────────────────
   Sociétés — suppression (ou archivage si historique)
   Une société sans aucune livraison ni offre est supprimée pour de bon
   (comptes de connexion inclus). Sinon elle est ARCHIVÉE : ses connexions sont
   bloquées et elle sort du dispatch, mais l'historique de livraisons, d'offres
   et de rapprochements reste intact (auditabilité PRD).
   ───────────────────────────────────────────────────────────── */
export async function deleteCompany(companyId: string, confirmName: string): Promise<DeleteCompanyResult> {
  const gate = await authorize("manage_companies", true);
  if (!gate.ok) return gate;
  const { auth } = gate;
  if (!companyId) return { ok: false, error: "Société introuvable." };

  try {
    const admin = createServiceClient();
    const { data: company } = await admin
      .from("delivery_companies")
      .select("id, name, archived_at")
      .eq("id", companyId)
      .maybeSingle();
    if (!company) return { ok: false, error: "Société introuvable." };
    if ((confirmName ?? "").trim() !== company.name) {
      return { ok: false, error: "Saisissez exactement le nom de la société pour confirmer." };
    }

    const { count: liveCount } = await admin
      .from("deliveries")
      .select("id", { count: "exact", head: true })
      .eq("delivery_company_id", companyId)
      .in("status", LIVE_DELIVERY_STATUSES);
    if ((liveCount ?? 0) > 0) {
      return {
        ok: false,
        error: "Des livraisons sont en cours ou en litige pour cette société : terminez-les d'abord.",
      };
    }

    const { count: deliveriesCount } = await admin
      .from("deliveries")
      .select("id", { count: "exact", head: true })
      .eq("delivery_company_id", companyId);
    const { count: offersCount } = await admin
      .from("delivery_offers")
      .select("id", { count: "exact", head: true })
      .eq("company_id", companyId);
    const hasHistory = (deliveriesCount ?? 0) > 0 || (offersCount ?? 0) > 0;

    const authIds = await collectCompanyAuthIds(admin, companyId);

    if (hasHistory) {
      const nowIso = new Date().toISOString();
      const { error } = await admin
        .from("delivery_companies")
        .update({ archived_at: nowIso, status: "suspended", suspended_at: nowIso })
        .eq("id", companyId);
      if (error) return { ok: false, error: "Archivage impossible." };

      await admin
        .from("delivery_employees")
        .update({ active: false, available: false })
        .eq("company_id", companyId);
      await setAuthBanned(admin, authIds, true);

      await logAudit(admin, actorOf(auth), {
        action: "company.archive",
        targetType: "company",
        targetId: companyId,
        summary: `Société « ${company.name} » archivée (historique conservé : ${deliveriesCount ?? 0} livraison(s), ${offersCount ?? 0} offre(s))`,
        details: { deliveries: deliveriesCount ?? 0, offers: offersCount ?? 0 },
      });
      revalidateSupport();
      return { ok: true, mode: "archived" };
    }

    const { error: deleteError } = await admin.from("delivery_companies").delete().eq("id", companyId);
    if (deleteError) return { ok: false, error: "Suppression impossible." };
    await deleteAuthUsers(admin, authIds);

    await logAudit(admin, actorOf(auth), {
      action: "company.delete",
      targetType: "company",
      targetId: companyId,
      summary: `Société « ${company.name} » supprimée (aucun historique)`,
    });
    revalidateSupport();
    return { ok: true, mode: "deleted" };
  } catch {
    return { ok: false, error: "Suppression impossible, réessayez." };
  }
}

/* ─────────────────────────────────────────────────────────────
   Sociétés — suppression définitive d'une société archivée
   L'archivage est la voie normale (historique conservé). Cette action est
   volontairement séparée et réservée aux sociétés DÉJÀ archivées : elle efface
   la société, ses comptes et son historique. Les livraisons passées survivent
   mais perdent leur lien avec la société.
   ───────────────────────────────────────────────────────────── */
export async function purgeCompany(companyId: string, confirmName: string): Promise<ActionResult> {
  const gate = await authorize("manage_companies", true);
  if (!gate.ok) return gate;
  const { auth } = gate;
  if (!companyId) return { ok: false, error: "Société introuvable." };

  try {
    const admin = createServiceClient();
    const { data: company } = await admin
      .from("delivery_companies")
      .select("id, name, archived_at")
      .eq("id", companyId)
      .maybeSingle();
    if (!company) return { ok: false, error: "Société introuvable." };
    if (!company.archived_at) {
      return { ok: false, error: "Archivez la société avant de la supprimer définitivement." };
    }
    if ((confirmName ?? "").trim() !== company.name) {
      return { ok: false, error: "Saisissez exactement le nom de la société pour confirmer." };
    }

    const authIds = await collectCompanyAuthIds(admin, companyId);
    const { error: deleteError } = await admin.from("delivery_companies").delete().eq("id", companyId);
    if (deleteError) return { ok: false, error: "Suppression définitive impossible." };
    await deleteAuthUsers(admin, authIds);

    await logAudit(admin, actorOf(auth), {
      action: "company.purge",
      targetType: "company",
      targetId: companyId,
      summary: `Société « ${company.name} » supprimée définitivement avec son historique`,
    });
    revalidateSupport();
    return { ok: true };
  } catch {
    return { ok: false, error: "Suppression définitive impossible." };
  }
}

/* ─────────────────────────────────────────────────────────────
   Sociétés — restauration d'une société archivée
   Elle revient « en attente » : le dev doit la ré-approuver explicitement.
   ───────────────────────────────────────────────────────────── */
export async function restoreCompany(companyId: string): Promise<ActionResult> {
  const gate = await authorize("manage_companies", true);
  if (!gate.ok) return gate;
  const { auth } = gate;
  if (!companyId) return { ok: false, error: "Société introuvable." };

  try {
    const admin = createServiceClient();
    const { data: company } = await admin
      .from("delivery_companies")
      .select("id, name, archived_at")
      .eq("id", companyId)
      .maybeSingle();
    if (!company) return { ok: false, error: "Société introuvable." };
    if (!company.archived_at) return { ok: false, error: "Cette société n'est pas archivée." };

    const { error } = await admin
      .from("delivery_companies")
      .update({ archived_at: null, status: "pending", suspended_at: null })
      .eq("id", companyId);
    if (error) return { ok: false, error: "Restauration impossible." };

    await setAuthBanned(admin, await collectCompanyAuthIds(admin, companyId), false);

    await logAudit(admin, actorOf(auth), {
      action: "company.restore",
      targetType: "company",
      targetId: companyId,
      summary: `Société « ${company.name} » restaurée (en attente d'approbation)`,
    });
    revalidateSupport();
    return { ok: true };
  } catch {
    return { ok: false, error: "Restauration impossible." };
  }
}

/* ─────────────────────────────────────────────────────────────
   Équipe support — admins ajoutés par le dev principal
   ───────────────────────────────────────────────────────────── */
export async function addSupportAdmin(input: {
  displayName: string;
  email: string;
  phone: string;
}): Promise<CredentialsResult> {
  const gate = await authorize("manage_support_team", true);
  if (!gate.ok) return gate;
  const { auth } = gate;

  const displayName = (input.displayName ?? "").trim();
  const email = normalizeEmail(input.email ?? "");
  const phoneRaw = (input.phone ?? "").trim();
  const phone = phoneRaw ? normalizePhone(phoneRaw) : null;
  if (!displayName) return { ok: false, error: "Nom de l'admin requis." };
  if (!isValidEmail(email)) return { ok: false, error: "Email invalide." };
  if (phoneRaw && !phone) return { ok: false, error: "Numéro invalide (ex. 70 12 34 56)." };

  const admin = createServiceClient();
  const password = generateTemporaryPassword();
  const user = await createAuthUser(admin, { email, password, displayName });
  if (!user.ok) return { ok: false, error: user.error };

  try {
    const { error: accountError } = await admin.from("accounts").insert({
      id: user.userId,
      role: "support_admin",
      merchant_id: null,
      company_id: null,
      employee_id: null,
    });
    if (accountError) {
      await deleteAuthUsers(admin, [user.userId]);
      return { ok: false, error: "Liaison du compte admin impossible (migration 012 appliquée ?)." };
    }

    const { error: memberError } = await admin.from("support_members").insert({
      id: user.userId,
      display_name: displayName,
      email,
      phone,
      created_by: auth.userId,
    });
    if (memberError) {
      await deleteAuthUsers(admin, [user.userId]); // supprime aussi la ligne accounts (cascade)
      return { ok: false, error: "Création du profil admin impossible." };
    }

    await logAudit(admin, actorOf(auth), {
      action: "team.add_admin",
      targetType: "support_member",
      targetId: user.userId,
      summary: `Admin support « ${displayName} » ajouté`,
      details: { email },
    });
    revalidateSupport();
    return {
      ok: true,
      credentials: {
        label: displayName,
        recipientName: displayName,
        recipientPhone: phone,
        email,
        loginIdentifier: email,
        password,
        loginUrl: await resolveLoginUrl(),
        kind: "support_admin",
      },
    };
  } catch {
    await deleteAuthUsers(admin, [user.userId]);
    return { ok: false, error: "Création impossible, réessayez." };
  }
}

/** Charge un admin support (jamais un dev principal) ou renvoie une erreur. */
async function loadAdminMember(admin: Admin, memberId: string) {
  const { data: account } = await admin.from("accounts").select("id, role").eq("id", memberId).maybeSingle();
  if (!account || account.role !== "support_admin") return null;
  const { data: member } = await admin
    .from("support_members")
    .select("id, display_name, email, phone, active")
    .eq("id", memberId)
    .maybeSingle();
  return member ?? null;
}

/** Remet en file les litiges non résolus pris en charge par un compte retiré. */
async function releaseClaims(admin: Admin, memberId: string): Promise<void> {
  await admin
    .from("delivery_incidents")
    .update({ claimed_by: null, claimed_at: null })
    .eq("claimed_by", memberId)
    .is("resolved_at", null);
}

export async function setSupportAdminActive(memberId: string, active: boolean): Promise<ActionResult> {
  const gate = await authorize("manage_support_team", true);
  if (!gate.ok) return gate;
  const { auth } = gate;
  if (!memberId) return { ok: false, error: "Admin introuvable." };

  try {
    const admin = createServiceClient();
    const member = await loadAdminMember(admin, memberId);
    if (!member) return { ok: false, error: "Admin introuvable." };

    const { error } = await admin
      .from("support_members")
      .update({ active, deactivated_at: active ? null : new Date().toISOString() })
      .eq("id", memberId);
    if (error) return { ok: false, error: "Mise à jour impossible." };

    await setAuthBanned(admin, [memberId], !active);
    if (!active) await releaseClaims(admin, memberId);

    await logAudit(admin, actorOf(auth), {
      action: active ? "team.reactivate" : "team.deactivate",
      targetType: "support_member",
      targetId: memberId,
      summary: `Admin support « ${member.display_name} » ${active ? "réactivé" : "désactivé"}`,
    });
    revalidateSupport();
    return { ok: true };
  } catch {
    return { ok: false, error: "Mise à jour impossible." };
  }
}

export async function removeSupportAdmin(memberId: string): Promise<ActionResult> {
  const gate = await authorize("manage_support_team", true);
  if (!gate.ok) return gate;
  const { auth } = gate;
  if (!memberId) return { ok: false, error: "Admin introuvable." };

  try {
    const admin = createServiceClient();
    const member = await loadAdminMember(admin, memberId);
    if (!member) return { ok: false, error: "Admin introuvable." };

    await releaseClaims(admin, memberId);
    // Supprimer l'utilisateur d'authentification supprime aussi `accounts` puis
    // `support_members` (cascade). Le journal garde le NOM de l'acteur : l'historique
    // de ses décisions reste lisible.
    if ((await deleteAuthUsers(admin, [memberId])) === 0) {
      return { ok: false, error: "Suppression impossible." };
    }

    await logAudit(admin, actorOf(auth), {
      action: "team.remove_admin",
      targetType: "support_member",
      targetId: memberId,
      summary: `Admin support « ${member.display_name} » supprimé`,
    });
    revalidateSupport();
    return { ok: true };
  } catch {
    return { ok: false, error: "Suppression impossible." };
  }
}

export async function resetSupportAdminPassword(memberId: string): Promise<CredentialsResult> {
  const gate = await authorize("manage_support_team", true);
  if (!gate.ok) return gate;
  const { auth } = gate;
  if (!memberId) return { ok: false, error: "Admin introuvable." };

  try {
    const admin = createServiceClient();
    const member = await loadAdminMember(admin, memberId);
    if (!member) return { ok: false, error: "Admin introuvable." };
    const email = member.email ?? (await getAuthEmail(admin, memberId));
    if (!email) return { ok: false, error: "Email de l'admin introuvable." };

    const password = generateTemporaryPassword();
    if (!(await setAuthPassword(admin, memberId, password))) {
      return { ok: false, error: "Réinitialisation impossible." };
    }

    await logAudit(admin, actorOf(auth), {
      action: "team.reset_password",
      targetType: "support_member",
      targetId: memberId,
      summary: `Mot de passe de l'admin « ${member.display_name} » réinitialisé`,
    });
    revalidateSupport();
    return {
      ok: true,
      credentials: {
        label: member.display_name,
        recipientName: member.display_name,
        recipientPhone: member.phone ?? null,
        email,
        loginIdentifier: email,
        password,
        loginUrl: await resolveLoginUrl(),
        kind: "support_admin",
      },
    };
  } catch {
    return { ok: false, error: "Réinitialisation impossible." };
  }
}

/* ─────────────────────────────────────────────────────────────
   Réglages — numéro WhatsApp Business unique du support
   ───────────────────────────────────────────────────────────── */
export async function updateSupportWhatsapp(number: string): Promise<ActionResult> {
  const gate = await authorize("manage_support_settings", true);
  if (!gate.ok) return gate;
  const { auth } = gate;

  const raw = (number ?? "").trim();
  const normalized = raw ? normalizePhone(raw) : null;
  if (raw && !normalized) return { ok: false, error: "Numéro invalide (ex. +226 70 12 34 56)." };

  try {
    const admin = createServiceClient();
    const { error } = await admin
      .from("platform_settings")
      .upsert({ id: 1, support_whatsapp_number: normalized }, { onConflict: "id" });
    if (error) return { ok: false, error: "Enregistrement impossible (migration 012 appliquée ?)." };

    await logAudit(admin, actorOf(auth), {
      action: "settings.whatsapp",
      targetType: "settings",
      targetId: "support_whatsapp_number",
      summary: normalized ? `Numéro WhatsApp du support défini : +${normalized}` : "Numéro WhatsApp du support retiré",
    });
    revalidateSupport();
    revalidatePath("/login");
    return { ok: true };
  } catch {
    return { ok: false, error: "Enregistrement impossible." };
  }
}

/* ─────────────────────────────────────────────────────────────
   Litiges — lecture d'un dossier pour les actions
   ───────────────────────────────────────────────────────────── */
interface IncidentContext {
  id: string;
  deliveryId: string;
  status: string;
  type: string;
  claimedBy: string | null;
  resolvedAt: string | null;
  merchantConfirmedAt: string | null;
  deliveryStatus: string | null;
  orderRef: string;
}

async function loadIncident(admin: Admin, incidentId: string): Promise<IncidentContext | null> {
  const { data } = await admin
    .from("delivery_incidents")
    .select(
      "id, delivery_id, status, type, claimed_by, resolved_at, merchant_confirmed_at, delivery:deliveries(status, order:orders(id))"
    )
    .eq("id", incidentId)
    .maybeSingle();
  if (!data) return null;
  const delivery = Array.isArray(data.delivery) ? data.delivery[0] : data.delivery;
  const order = Array.isArray(delivery?.order) ? delivery?.order[0] : delivery?.order;
  return {
    id: data.id,
    deliveryId: data.delivery_id,
    status: data.status,
    type: data.type,
    claimedBy: data.claimed_by,
    resolvedAt: data.resolved_at,
    merchantConfirmedAt: data.merchant_confirmed_at,
    deliveryStatus: delivery?.status ?? null,
    orderRef: `#SU-${shortId(order?.id ?? data.delivery_id)}`,
  };
}

/* ─────────────────────────────────────────────────────────────
   Litiges — prise en charge / remise en file
   ───────────────────────────────────────────────────────────── */
export async function claimIncident(incidentId: string): Promise<ActionResult> {
  const gate = await authorize("resolve_incident");
  if (!gate.ok) return gate;
  const { auth } = gate;
  if (!incidentId) return { ok: false, error: "Litige introuvable." };

  try {
    const admin = createServiceClient();
    const incident = await loadIncident(admin, incidentId);
    if (!incident) return { ok: false, error: "Litige introuvable." };
    if (incident.resolvedAt) return { ok: false, error: "Litige déjà résolu." };

    let takeover = false;
    if (incident.claimedBy && incident.claimedBy !== auth.userId) {
      if (!auth.isOwner) {
        return { ok: false, error: "Ce litige est déjà pris en charge par un autre membre du Support." };
      }
      takeover = true; // le dev principal peut reprendre un dossier
    }

    const { data, error } = await admin
      .from("delivery_incidents")
      .update({ claimed_by: auth.userId, claimed_at: new Date().toISOString() })
      .eq("id", incidentId)
      .is("resolved_at", null)
      .select("id");
    if (error) return { ok: false, error: "Prise en charge impossible." };
    if (!data || data.length === 0) return { ok: false, error: "Litige déjà résolu." };

    await logAudit(admin, actorOf(auth), {
      action: "dispute.claim",
      targetType: "incident",
      targetId: incidentId,
      summary: takeover
        ? `${auth.name} reprend le dossier ${incident.orderRef}`
        : `${auth.name} prend en charge le dossier ${incident.orderRef}`,
    });
    revalidateSupport();
    return { ok: true };
  } catch {
    return { ok: false, error: "Prise en charge impossible." };
  }
}

export async function unclaimIncident(incidentId: string): Promise<ActionResult> {
  const gate = await authorize("resolve_incident");
  if (!gate.ok) return gate;
  const { auth } = gate;
  if (!incidentId) return { ok: false, error: "Litige introuvable." };

  try {
    const admin = createServiceClient();
    const incident = await loadIncident(admin, incidentId);
    if (!incident) return { ok: false, error: "Litige introuvable." };
    if (incident.resolvedAt) return { ok: false, error: "Litige déjà résolu." };
    if (!incident.claimedBy) return { ok: true };
    if (incident.claimedBy !== auth.userId && !auth.isOwner) return { ok: false, error: "forbidden" };

    const { error } = await admin
      .from("delivery_incidents")
      .update({ claimed_by: null, claimed_at: null })
      .eq("id", incidentId)
      .is("resolved_at", null);
    if (error) return { ok: false, error: "Mise à jour impossible." };

    await logAudit(admin, actorOf(auth), {
      action: "dispute.unclaim",
      targetType: "incident",
      targetId: incidentId,
      summary: `${auth.name} remet le dossier ${incident.orderRef} en file`,
    });
    revalidateSupport();
    return { ok: true };
  } catch {
    return { ok: false, error: "Mise à jour impossible." };
  }
}

/* ─────────────────────────────────────────────────────────────
   Litiges — note interne (chronologie du dossier)
   ───────────────────────────────────────────────────────────── */
export async function addIncidentNote(incidentId: string, note: string): Promise<ActionResult> {
  const gate = await authorize("resolve_incident");
  if (!gate.ok) return gate;
  const { auth } = gate;

  const text = (note ?? "").trim();
  if (!incidentId) return { ok: false, error: "Litige introuvable." };
  if (!text) return { ok: false, error: "Écrivez une note avant d'enregistrer." };

  try {
    const admin = createServiceClient();
    const incident = await loadIncident(admin, incidentId);
    if (!incident) return { ok: false, error: "Litige introuvable." };

    await logAudit(admin, actorOf(auth), {
      action: "dispute.note",
      targetType: "incident",
      targetId: incidentId,
      summary: text.slice(0, 500),
    });
    revalidateSupport();
    return { ok: true };
  } catch {
    return { ok: false, error: "Enregistrement impossible." };
  }
}

/* ─────────────────────────────────────────────────────────────
   Litiges — résolution d'un litige classique (hors OTP / retour marchand)
   Motif obligatoire, acteur enregistré. Le Support résout ainsi TOUS les
   types de litiges ; les cas OTP et retour ont leurs actions dédiées ci-dessous.
   ───────────────────────────────────────────────────────────── */
export async function resolveIncident(incidentId: string, resolution: IncidentResolution): Promise<ActionResult> {
  const gate = await authorize("resolve_incident");
  if (!gate.ok) return gate;
  const { auth } = gate;
  if (!incidentId) return { ok: false, error: "Litige introuvable." };

  const kind = resolution?.kind;
  if (kind !== "resolved" && kind !== "no_action" && kind !== "founded") {
    return { ok: false, error: "Issue invalide." };
  }
  const reason = (resolution?.reason ?? "").trim();
  if (!reason) return { ok: false, error: "Motif de résolution requis." };

  try {
    const admin = createServiceClient();
    const incident = await loadIncident(admin, incidentId);
    if (!incident) return { ok: false, error: "Litige introuvable." };
    if (incident.resolvedAt) return { ok: false, error: "Litige déjà résolu." };
    if (incident.type === "otp_invalide" && incident.deliveryStatus === "otp_pending_support") {
      return { ok: false, error: "Litige OTP : utilisez « Libérer » ou « Bloquer le paiement »." };
    }
    if (incident.status === "returned_to_merchant" && !incident.merchantConfirmedAt) {
      return { ok: false, error: "Confirmez d'abord la réception du retour par le marchand." };
    }

    const nowIso = new Date().toISOString();
    const { data, error } = await admin
      .from("delivery_incidents")
      .update({
        status: "resolved",
        resolved_by: auth.userId,
        resolution_note: reason.slice(0, 500),
        resolution_kind: kind satisfies ResolutionKind,
        resolved_at: nowIso,
        claimed_by: incident.claimedBy ?? auth.userId,
        claimed_at: incident.claimedBy ? undefined : nowIso,
      })
      .eq("id", incidentId)
      .is("resolved_at", null)
      .select("id");
    if (error) return { ok: false, error: "Résolution impossible." };
    if (!data || data.length === 0) return { ok: false, error: "Litige déjà résolu." };

    await logAudit(admin, actorOf(auth), {
      action: "dispute.resolve",
      targetType: "incident",
      targetId: incidentId,
      summary: `${incident.orderRef} — ${RESOLUTION_KIND_LABELS[kind]} : ${reason}`.slice(0, 500),
      details: { kind },
    });
    revalidateSupport();
    return { ok: true };
  } catch {
    return { ok: false, error: "Résolution impossible, réessayez." };
  }
}

/**
 * Clôt les incidents ouverts d'une livraison en enregistrant l'acteur, le
 * motif, l'issue et l'horodatage. Idempotent : les lignes déjà résolues ne sont
 * pas re-touchées (`.is("resolved_at", null)`). Retourne les ids clos (audit).
 */
async function closeOpenIncidents(
  admin: Admin,
  deliveryId: string,
  resolvedBy: string,
  note: string,
  kind: ResolutionKind
): Promise<string[]> {
  const { data } = await admin
    .from("delivery_incidents")
    .update({
      status: "resolved",
      resolved_by: resolvedBy,
      resolution_note: note.slice(0, 500),
      resolution_kind: kind,
      resolved_at: new Date().toISOString(),
    })
    .eq("delivery_id", deliveryId)
    .is("resolved_at", null)
    .select("id");
  return (data ?? []).map((row) => row.id as string);
}

/* ─────────────────────────────────────────────────────────────
   Incident OTP épuisé — libérer ou bloquer le paiement (BR-10/13)
   ───────────────────────────────────────────────────────────── */
export async function resolveOtpIncident(deliveryId: string, resolution: OtpResolution): Promise<ActionResult> {
  const gate = await authorize("release_block_payment");
  if (!gate.ok) return gate;
  const { auth } = gate;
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

      const closed = await closeOpenIncidents(
        admin,
        deliveryId,
        auth.userId,
        `Paiement libéré par le Support : ${reason}`,
        "payment_released"
      );
      for (const incidentId of closed) {
        await logAudit(admin, actorOf(auth), {
          action: "dispute.payment_release",
          targetType: "incident",
          targetId: incidentId,
          summary: `Paiement libéré — ${reason}`.slice(0, 500),
        });
      }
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
    const closed = await closeOpenIncidents(
      admin,
      deliveryId,
      auth.userId,
      `Paiement bloqué par le Support : ${reason}`,
      "payment_blocked"
    );
    for (const incidentId of closed) {
      await logAudit(admin, actorOf(auth), {
        action: "dispute.payment_block",
        targetType: "incident",
        targetId: incidentId,
        summary: `Paiement bloqué — ${reason}`.slice(0, 500),
      });
    }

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
  const gate = await authorize("confirm_return");
  if (!gate.ok) return gate;
  const { auth } = gate;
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
        resolution_kind: "return_confirmed",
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

    for (const row of updated) {
      await logAudit(admin, actorOf(auth), {
        action: "dispute.return_confirmed",
        targetType: "incident",
        targetId: row.id as string,
        summary: "Retour physiquement reçu par le marchand — confirmé par le Support",
      });
    }

    revalidateSupport();
    return { ok: true };
  } catch {
    return { ok: false, error: "Confirmation impossible." };
  }
}
