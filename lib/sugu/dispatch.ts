/**
 * lib/sugu/dispatch.ts
 * Moteur de dispatch séquentiel et classé (W-03, FR-07/08, BR-04/05, D-03).
 *
 * Principe :
 *   1. Éligibilité (BR-04, FR-07) : sociétés `approved` dont les zones couvrent
 *      À LA FOIS le point de retrait marchand et la destination client.
 *   2. Classement (D-03) : 40 % capacité coursiers disponibles, 30 % proximité
 *      du retrait, 20 % vitesse d'acceptation historique, 10 % fiabilité.
 *      La proximité est un signal INTERNE de dispatch ; elle n'implique jamais
 *      un GPS live côté client (clarification W-03).
 *   3. Offre séquentielle (BR-05) : une seule offre active à la fois, fenêtre de
 *      `offer_window_minutes` (2 min). À l'expiration ou au refus, offre au rang
 *      suivant. Tous épuisés → statut `no_capacity` (« Aucune capacité disponible »).
 *
 * L'expiration est traitée de façon paresseuse (au démarrage d'une action de
 * dispatch), sans dépendre d'un cron — conforme à « le transport temps réel
 * exact est une décision d'architecture ».
 *
 * Module serveur (service-role) ; PAS un fichier "use server" : importé par les
 * actions gestionnaire/dispatch. Toutes les écritures sont scopées app_sugu.
 */
import { createServiceClient } from "@/lib/supabase/service-client";
import { friendlyDbError, getPlatformSettings } from "@/lib/sugu/queries";
import { haversineKm } from "@/lib/sugu/geo";
import { pointInBBox } from "@/lib/sugu/rules";

/** Pondérations confirmées du classement (D-03). Somme = 1. */
export const RANKING_WEIGHTS = {
  capacity: 0.4,
  proximity: 0.3,
  acceptanceSpeed: 0.2,
  reliability: 0.1,
} as const;

/** Candidat classé avec ses métriques brutes et son score normalisé. */
export interface RankedCompany {
  companyId: string;
  name: string;
  score: number;
  metrics: {
    availableCouriers: number;
    pickupDistanceKm: number | null;
    avgAcceptSeconds: number | null;
    reliability: number | null;
  };
}

interface CompanyRow {
  id: string;
  name: string;
  lat: number | null;
  lng: number | null;
  status: string;
  zones: { min_lat: number; min_lng: number; max_lat: number; max_lng: number }[];
  employees: { id: string; available: boolean; active: boolean }[];
}

interface DispatchContext {
  deliveryId: string;
  merchantLat: number | null;
  merchantLng: number | null;
  clientLat: number | null;
  clientLng: number | null;
}

/** Résout le contexte géographique d'une livraison (marchand + client). */
async function loadDispatchContext(deliveryId: string): Promise<DispatchContext | null> {
  const admin = createServiceClient();
  const { data, error } = await admin
    .from("deliveries")
    .select("id, order:orders(lat, lng, merchant:merchants(lat, lng))")
    .eq("id", deliveryId)
    .maybeSingle();
  if (error) throw friendlyDbError(error, "Contexte de dispatch");
  if (!data) return null;

  const order = Array.isArray(data.order) ? data.order[0] : (data.order as unknown);
  const o = order as {
    lat: number | null;
    lng: number | null;
    merchant?: { lat: number | null; lng: number | null } | { lat: number | null; lng: number | null }[];
  } | null;
  const merchant = Array.isArray(o?.merchant) ? o?.merchant[0] : o?.merchant;
  return {
    deliveryId,
    merchantLat: merchant?.lat ?? null,
    merchantLng: merchant?.lng ?? null,
    clientLat: o?.lat ?? null,
    clientLng: o?.lng ?? null,
  };
}

/** Une société couvre-t-elle les DEUX extrémités via ses zones ? (BR-04) */
function coversBothEndpoints(company: CompanyRow, ctx: DispatchContext): boolean {
  if (ctx.merchantLat == null || ctx.merchantLng == null) return false;
  if (ctx.clientLat == null || ctx.clientLng == null) return false;
  const covers = (lat: number, lng: number) =>
    company.zones.some((z) => pointInBBox(lat, lng, z.min_lat, z.min_lng, z.max_lat, z.max_lng));
  return covers(ctx.merchantLat, ctx.merchantLng) && covers(ctx.clientLat, ctx.clientLng);
}

/** Normalisation min-max ; retourne 0.5 si tous les candidats sont identiques. */
function normalize(values: (number | null)[], invert = false): number[] {
  const nums = values.filter((v): v is number => v != null);
  if (nums.length === 0) return values.map(() => 0.5);
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  if (max === min) return values.map((v) => (v == null ? 0.5 : 0.5));
  return values.map((v) => {
    if (v == null) return 0.5;
    const norm = (v - min) / (max - min);
    return invert ? 1 - norm : norm;
  });
}

/**
 * Vitesse d'acceptation historique moyenne (secondes) par société :
 * plus c'est rapide, meilleur c'est (donc normalisé en inversé).
 */
async function loadAcceptanceSpeed(companyIds: string[]): Promise<Map<string, number>> {
  const admin = createServiceClient();
  if (companyIds.length === 0) return new Map();
  const { data } = await admin
    .from("delivery_offers")
    .select("company_id, offered_at, responded_at")
    .eq("response", "accepted")
    .in("company_id", companyIds);
  const acc = new Map<string, { total: number; n: number }>();
  (data ?? []).forEach((o) => {
    if (!o.responded_at || !o.offered_at) return;
    const secs = (new Date(o.responded_at).getTime() - new Date(o.offered_at).getTime()) / 1000;
    if (!Number.isFinite(secs) || secs < 0) return;
    const cur = acc.get(o.company_id) ?? { total: 0, n: 0 };
    cur.total += secs;
    cur.n += 1;
    acc.set(o.company_id, cur);
  });
  const out = new Map<string, number>();
  acc.forEach((v, k) => out.set(k, v.total / v.n));
  return out;
}

/**
 * Fiabilité historique : livraisons livrées / (livrées + incidents).
 * `null` si pas d'historique (score neutre 0.5).
 */
async function loadReliability(companyIds: string[]): Promise<Map<string, number>> {
  const admin = createServiceClient();
  if (companyIds.length === 0) return new Map();
  const { data } = await admin
    .from("deliveries")
    .select("delivery_company_id, status")
    .in("delivery_company_id", companyIds)
    .in("status", ["delivered", "closed", "returned", "incident", "otp_pending_support"]);
  const acc = new Map<string, { good: number; total: number }>();
  (data ?? []).forEach((d) => {
    const cur = acc.get(d.delivery_company_id) ?? { good: 0, total: 0 };
    cur.total += 1;
    if (d.status === "delivered" || d.status === "closed") cur.good += 1;
    acc.set(d.delivery_company_id, cur);
  });
  const out = new Map<string, number>();
  acc.forEach((v, k) => out.set(k, v.total > 0 ? v.good / v.total : 0.5));
  return out;
}

/**
 * Classe les sociétés éligibles pour une livraison (W-03, D-03).
 * Retourne la liste triée du meilleur score au plus faible.
 */
export async function rankCompanies(deliveryId: string): Promise<RankedCompany[]> {
  const ctx = await loadDispatchContext(deliveryId);
  if (!ctx) return [];

  const admin = createServiceClient();
  const { data: companies, error } = await admin
    .from("delivery_companies")
    .select("id, name, lat, lng, status, zones:company_service_zones(min_lat, min_lng, max_lat, max_lng), employees:delivery_employees(id, available, active)")
    .eq("status", "approved");
  if (error) throw friendlyDbError(error, "Classement des sociétés");

  const eligible = ((companies ?? []) as unknown as CompanyRow[]).filter((c) => coversBothEndpoints(c, ctx));
  if (eligible.length === 0) return [];

  // Sociétés déjà sollicitées pour cette livraison (offres passées) : exclues.
  const { data: existingOffers } = await admin
    .from("delivery_offers")
    .select("company_id")
    .eq("delivery_id", deliveryId);
  const alreadyOffered = new Set((existingOffers ?? []).map((o) => o.company_id));
  const candidates = eligible.filter((c) => !alreadyOffered.has(c.id));
  if (candidates.length === 0) return [];

  const ids = candidates.map((c) => c.id);
  const [acceptSpeed, reliability] = await Promise.all([
    loadAcceptanceSpeed(ids),
    loadReliability(ids),
  ]);

  const available = candidates.map(
    (c) => c.employees.filter((e) => e.active && e.available).length
  );
  const proximity = candidates.map((c) =>
    haversineKm(c.lat, c.lng, ctx.merchantLat, ctx.merchantLng)
  );
  const acceptSecs = candidates.map((c) => acceptSpeed.get(c.id) ?? null);
  const reliabilityVals = candidates.map((c) => reliability.get(c.id) ?? null);

  // Capacité : plus de coursiers disponibles = meilleur (normal direct).
  const nCapacity = normalize(available, false);
  // Proximité : plus proche du retrait = meilleur (distance inversée).
  const nProximity = normalize(proximity, true);
  // Vitesse d'acceptation : plus rapide = meilleur (secondes inversées).
  const nSpeed = normalize(acceptSecs, true);
  // Fiabilité : taux de réussite direct.
  const nReliability = normalize(reliabilityVals, false);

  const ranked: RankedCompany[] = candidates.map((c, i) => ({
    companyId: c.id,
    name: c.name,
    score:
      RANKING_WEIGHTS.capacity * nCapacity[i] +
      RANKING_WEIGHTS.proximity * nProximity[i] +
      RANKING_WEIGHTS.acceptanceSpeed * nSpeed[i] +
      RANKING_WEIGHTS.reliability * nReliability[i],
    metrics: {
      availableCouriers: available[i],
      pickupDistanceKm: proximity[i],
      avgAcceptSeconds: acceptSecs[i],
      reliability: reliabilityVals[i],
    },
  }));

  return ranked.sort((a, b) => b.score - a.score);
}

/**
 * Marque expirées les offres `pending` dont la fenêtre est dépassée, puis
 * propose la livraison à la société classée suivante. Si aucun candidat n'est
 * disponible, bascule la livraison en `no_capacity` (BR-05, W-02/03).
 *
 * @returns la société à qui l'offre vient d'être faite, ou `null` si épuisé.
 */
export async function offerToNextCompany(deliveryId: string): Promise<string | null> {
  const admin = createServiceClient();
  const now = new Date();

  // 1. Expire les offres en attente dépassées (défense : idempotent).
  await admin
    .from("delivery_offers")
    .update({ response: "expired", responded_at: now.toISOString() })
    .eq("delivery_id", deliveryId)
    .eq("response", "pending")
    .lt("expires_at", now.toISOString());

  // 2. Une offre déjà acceptée/active bloque tout nouvel envoi.
  const { data: accepted } = await admin
    .from("delivery_offers")
    .select("id")
    .eq("delivery_id", deliveryId)
    .eq("response", "accepted")
    .maybeSingle();
  if (accepted) return null;

  // 3. Prochaine société classée non encore sollicitée.
  const ranked = await rankCompanies(deliveryId);
  const settings = await getPlatformSettings();

  if (ranked.length === 0) {
    await admin
      .from("deliveries")
      .update({ status: "no_capacity", delivery_company_id: null, confirm_deadline: null })
      .eq("id", deliveryId);
    return null;
  }

  const next = ranked[0];
  const { data: maxRank } = await admin
    .from("delivery_offers")
    .select("rank")
    .eq("delivery_id", deliveryId)
    .order("rank", { ascending: false })
    .limit(1)
    .maybeSingle();
  const rank = (maxRank?.rank ?? 0) + 1;
  const expiresAt = new Date(now.getTime() + settings.offer_window_minutes * 60_000);

  const { error } = await admin.from("delivery_offers").insert({
    delivery_id: deliveryId,
    company_id: next.companyId,
    rank,
    score: Number(next.score.toFixed(4)),
    offered_at: now.toISOString(),
    expires_at: expiresAt.toISOString(),
    response: "pending",
  });
  if (error) throw friendlyDbError(error, "Offre de dispatch");

  // La livraison repasse en attente de confirmation société, liée à l'offerte.
  await admin
    .from("deliveries")
    .update({
      status: "pending_company_confirm",
      delivery_company_id: next.companyId,
      confirm_deadline: expiresAt.toISOString(),
    })
    .eq("id", deliveryId);

  return next.companyId;
}

/**
 * Marques expirées les offres dont la fenêtre de réponse est dépassée pour une
 * société donnée, puis enchaîne au rang suivant (BR-05). Appelé en LECTURE du
 * tableau de bord : en MVP l'expiration est paresseuse, sans dépendance à un
 * cron (décision d'architecture documentée). Borné à 20 livraisons par passage.
 */
export async function sweepExpiredOffersForCompany(companyId: string): Promise<void> {
  const admin = createServiceClient();
  const { data } = await admin
    .from("deliveries")
    .select("id")
    .eq("delivery_company_id", companyId)
    .eq("status", "pending_company_confirm")
    .lt("confirm_deadline", new Date().toISOString())
    .limit(20);
  for (const row of data ?? []) {
    await offerToNextCompany(row.id).catch(() => undefined);
  }
}

/**
 * Balaye les demandes ENCORE LIBRES (`requested`) — celles qu'aucune société
 * n'a encore reçues — et lance le dispatch classé pour chacune (W-02 → W-03,
 * FR-08, BR-05).
 *
 * Rôle : l'admission d'une commande payée (migration 006,
 * `app_sugu.intake_order`) crée la mission en `requested`, mais ne choisit
 * JAMAIS de société — le classement pondéré (D-03) vit ici, en TypeScript, et
 * n'est pas dupliqué en SQL. Cette fonction est donc le chaînon
 * « requested → offre », appelé paresseusement à la lecture des surfaces de
 * pilotage (tableau de bord société, console Support), conformément à la
 * décision d'architecture « pas d'ordonnanceur en MVP ».
 *
 * Borné à `limit` demandes par passage (les plus anciennes d'abord) pour ne
 * jamais transformer une lecture de page en tâche de fond. Une demande sans
 * société éligible bascule `no_capacity` (BR-05) — jamais silencieusement.
 *
 * @returns le nombre de demandes effectivement offertes à une société.
 */
export async function sweepPendingDispatch(limit = 20): Promise<number> {
  const admin = createServiceClient();
  const { data } = await admin
    .from("deliveries")
    .select("id")
    .eq("status", "requested")
    .order("requested_at", { ascending: true })
    .limit(limit);

  let offered = 0;
  for (const row of data ?? []) {
    // Échec d'une demande : on n'interrompt pas le balayage des suivantes
    // (une offre concurrente ou une donnée incomplète ne doit pas bloquer la
    // file entière).
    const companyId = await offerToNextCompany(row.id).catch(() => null);
    if (companyId) offered += 1;
  }
  return offered;
}

/**
 * Balaye les offres expirées de TOUTES les sociétés et enchaîne sur la société
 * classée suivante (BR-05, W-03).
 *
 * Complète `sweepExpiredOffersForCompany` : une offre adressée à une société
 * qui ne se connecte pas ne doit pas bloquer la course pour tout le monde.
 * Comme l'expiration est paresseuse (pas d'ordonnanceur en MVP), la première
 * surface de pilotage ouverte fait avancer la file — ici, sans filtre société.
 * Borné à `limit` livraisons par passage, les échéances les plus proches
 * d'abord ; les autres passent au chargement suivant.
 *
 * @returns le nombre de livraisons ré-offertes à une société.
 */
export async function sweepExpiredOffersGlobal(limit = 20): Promise<number> {
  const admin = createServiceClient();
  const { data } = await admin
    .from("deliveries")
    .select("id")
    .eq("status", "pending_company_confirm")
    .lt("confirm_deadline", new Date().toISOString())
    .order("confirm_deadline", { ascending: true })
    .limit(limit);

  let advanced = 0;
  for (const row of data ?? []) {
    const companyId = await offerToNextCompany(row.id).catch(() => null);
    if (companyId) advanced += 1;
  }
  return advanced;
}

/** Démarre le dispatch d'une nouvelle demande (W-02 → W-03). */
export async function startDispatch(deliveryId: string): Promise<string | null> {
  return offerToNextCompany(deliveryId);
}

/**
 * Balaye les offres expirées d'une livraison et enchaîne sur la société
 * suivante le cas échéant. À appeler en lecture (dashboard) et avant action.
 */
export async function sweepExpiredOffers(deliveryId: string): Promise<void> {
  const admin = createServiceClient();
  const now = new Date();
  const { data: pending } = await admin
    .from("delivery_offers")
    .select("id, expires_at")
    .eq("delivery_id", deliveryId)
    .eq("response", "pending")
    .maybeSingle();
  if (pending && new Date(pending.expires_at).getTime() < now.getTime()) {
    await offerToNextCompany(deliveryId);
  }
}
