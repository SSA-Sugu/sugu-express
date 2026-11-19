/**
 * scripts/seed-order.mjs
 * Crée une COMMANDE PAYÉE de test (côté Sugu/Biolink) pour valider la chaîne de
 * livraison Sugu Express de bout en bout :
 *
 *   1. boutique de test — utilisateur auth + `app_biolink.profiles` avec un pin
 *      GPS (le pin est indispensable : sans lui, aucune livraison n'est
 *      chiffrable ni dispatchable) ;
 *   2. client + adresse avec GPS, dans la zone Ouagadougou / Saaba ;
 *   3. commande `paid` + `delivery` (+ lignes) et OTP de décaissement ;
 *   4. vérifications : le trigger de synchronisation doit créer
 *      `app_sugu.orders`, et l'admission (migration 006) la mission
 *      `app_sugu.deliveries`. Si la migration 006 n'est pas encore appliquée,
 *      le script le signale et crée la mission lui-même (mode de secours) pour
 *      que le parcours reste testable immédiatement.
 *
 * Usage :
 *   node scripts/seed-order.mjs [email] [motDePasse]
 * Variables optionnelles :
 *   SEED_ORDER_STORE_EMAIL, SEED_ORDER_STORE_PASSWORD, SEED_ORDER_STORE_NAME,
 *   SEED_ORDER_OTP (code à 6 chiffres), SEED_ORDER_CLEAN=1 (purge les
 *   précédentes commandes de test de la boutique avant création).
 * Requis dans .env.local :
 *   NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
 *
 * ⚠️ Écrit dans la base PARTAGÉE avec Biolink (schémas `app_biolink` et
 *    `app_sugu`). Données de test jetables. La boutique créée est dédiée au
 *    test (`SEED_ORDER_STORE_EMAIL`) : elle n'appartient à aucun marchand réel.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

/* ── Valeurs par défaut ─────────────────────────────────────────────────── */
const DEFAULT_EMAIL = "boutique@sugu.test";
const DEFAULT_PASSWORD = "SuguExpress!2026";
const DEFAULT_STORE_NAME = "Boutique Test Sugu";

/** Pin boutique (Ouagadougou centre) — dans la bbox Ouagadougou/Saaba. */
const STORE_POINT = { lat: 12.3714, lng: -1.5197 };
/** GPS client (Zone du Bois) — ~4 km du pin → 1er palier tarifaire. */
const CLIENT_POINT = { lat: 12.402, lng: -1.5 };

const CLIENT = {
  name: "Awa Ouédraogo",
  phone: "+22670112233",
  label: "Domicile",
  fullAddress: "Zone du Bois, rue 12.34, Ouagadougou",
  landmark: "Face à la pharmacie du marché",
};

const ORDER = {
  notes: "Commande de test — parcours livraison Sugu Express.",
  productName: "Sac à main cuir (test)",
  unitPrice: 12000,
  quantity: 1,
};

/* ── Miroir TypeScript des paliers SQL (FR-06, D-02) ────────────────────── */
const MAX_DISTANCE_KM = 17.5;

function deliveryFeeFor(distanceKm) {
  if (distanceKm == null || distanceKm < 0) return null;
  if (distanceKm < 8) return 1000;
  if (distanceKm < 13) return 1500;
  if (distanceKm <= MAX_DISTANCE_KM) return 2000;
  return null;
}

function haversineKm(a, b) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/* ── .env.local sans dépendance externe ─────────────────────────────────── */
function loadEnvLocal() {
  const file = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(file)) return;
  for (const raw of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const line = raw.trim().replace(/^export\s+/, "");
    if (!line || line.startsWith("#")) continue;
    const i = line.indexOf("=");
    if (i === -1) continue;
    const key = line.slice(0, i).trim();
    let val = line.slice(i + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = val;
  }
}

loadEnvLocal();

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !serviceKey) {
  console.error(
    "❌ .env.local doit contenir NEXT_PUBLIC_SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY."
  );
  process.exit(1);
}

const storeEmail = String(
  process.argv[2] || process.env.SEED_ORDER_STORE_EMAIL || DEFAULT_EMAIL
)
  .trim()
  .toLowerCase();
const storePassword = String(
  process.argv[3] || process.env.SEED_ORDER_STORE_PASSWORD || DEFAULT_PASSWORD
);
const storeName = process.env.SEED_ORDER_STORE_NAME || DEFAULT_STORE_NAME;

/** Clients Supabase : un par schéma (le projet est partagé avec Biolink). */
const sugu = createClient(url, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
  db: { schema: "app_sugu" },
});
const biolink = createClient(url, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
  db: { schema: "app_biolink" },
});

/* ── Helpers de résolution / création ───────────────────────────────────── */

async function findUserByEmail(target) {
  for (let page = 1; page <= 50; page += 1) {
    const { data, error } = await sugu.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    const users = data?.users ?? [];
    const hit = users.find((u) => String(u.email || "").toLowerCase() === target);
    if (hit) return hit;
    if (users.length < 1000) return null;
  }
  return null;
}

/** Boutique de test : utilisateur auth (le profil est créé par trigger). */
async function ensureStoreUser() {
  const { data, error } = await sugu.auth.admin.createUser({
    email: storeEmail,
    password: storePassword,
    email_confirm: true,
  });
  if (!error && data?.user) return data.user.id;

  const msg = String(error?.message || "").toLowerCase();
  if (msg.includes("already") || msg.includes("registered") || msg.includes("exist")) {
    const existing = await findUserByEmail(storeEmail);
    if (existing) {
      const { error: updErr } = await sugu.auth.admin.updateUserById(existing.id, {
        password: storePassword,
      });
      if (updErr) throw updErr;
      return existing.id;
    }
  }
  throw error || new Error("createUser a échoué");
}

/**
 * Profil boutique : le pin GPS est LE prérequis de toute la chaîne (devis
 * Biolink, zone de couverture Express, distance marchand → client).
 * Mise à jour seule : le slug (contraint d'unicité) est laissé au trigger.
 */
async function ensureStoreProfile(storeId) {
  const { error } = await biolink
    .from("profiles")
    .update({
      business_name: storeName,
      whatsapp_number: CLIENT.phone,
      location_lat: STORE_POINT.lat,
      location_lng: STORE_POINT.lng,
    })
    .eq("id", storeId);
  if (error) throw error;
}

async function ensureCustomer(storeId) {
  const { data: existing, error: readError } = await biolink
    .from("customers")
    .select("id")
    .eq("store_id", storeId)
    .eq("phone", CLIENT.phone)
    .maybeSingle();
  if (readError) throw readError;
  if (existing) return existing.id;

  const { data, error } = await biolink
    .from("customers")
    .insert({ store_id: storeId, phone: CLIENT.phone, name: CLIENT.name })
    .select("id")
    .single();
  if (error) throw error;
  return data.id;
}

async function ensureAddress(customerId) {
  const { data: existing, error: readError } = await biolink
    .from("addresses")
    .select("id")
    .eq("customer_id", customerId)
    .eq("full_address", CLIENT.fullAddress)
    .maybeSingle();
  if (readError) throw readError;
  if (existing) {
    await biolink
      .from("addresses")
      .update({ gps_lat: CLIENT_POINT.lat, gps_lng: CLIENT_POINT.lng, landmark: CLIENT.landmark })
      .eq("id", existing.id);
    return existing.id;
  }

  const { data, error } = await biolink
    .from("addresses")
    .insert({
      customer_id: customerId,
      label: CLIENT.label,
      full_address: CLIENT.fullAddress,
      landmark: CLIENT.landmark,
      gps_lat: CLIENT_POINT.lat,
      gps_lng: CLIENT_POINT.lng,
    })
    .select("id")
    .single();
  if (error) throw error;
  return data.id;
}

/** Purge optionnelle des commandes de test précédentes de cette boutique. */
async function purgePreviousTestOrders(storeId) {
  const { data: orders } = await biolink.from("orders").select("id").eq("store_id", storeId);
  if (!orders || orders.length === 0) return 0;
  // Cascade : app_biolink.deliveries → app_sugu.orders → app_sugu.deliveries.
  const { error } = await biolink
    .from("orders")
    .delete()
    .in("id", orders.map((o) => o.id));
  if (error) throw error;
  return orders.length;
}

/** Code OTP de décaissement : 6 chiffres + empreinte SHA-256 (BR-13). */
function generateOtp() {
  const forced = String(process.env.SEED_ORDER_OTP || "").trim();
  if (/^\d{6}$/.test(forced)) return forced;
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
}

function hashOtp(code) {
  return crypto.createHash("sha256").update(code, "utf8").digest("hex");
}

/** Commande Biolink payée + livraison (le trigger de sync fait le reste). */
async function createPaidOrder({ storeId, customerId, addressId, fee }) {
  const subtotal = ORDER.unitPrice * ORDER.quantity;
  const otpCode = generateOtp();
  const nowIso = new Date().toISOString();

  const { data: order, error } = await biolink
    .from("orders")
    .insert({
      store_id: storeId,
      customer_id: customerId,
      status: "paid", // déclenche la synchronisation Express (migration 001)
      delivery_type: "delivery",
      delivery_address_id: addressId,
      notes: ORDER.notes,
      subtotal,
      // Frais client = palier de distance (BR-02). Espèces du livreur.
      delivery_fee: fee,
      total: subtotal + fee,
      // Répartition BR-11 : montant produit détenu par Sugu / cash livraison.
      product_total: subtotal,
      delivery_cash: fee,
      // OTP de livraison généré à la confirmation du paiement (FR-12).
      otp_code: otpCode,
      otp_hash: hashOtp(otpCode),
      otp_created_at: nowIso,
    })
    .select("id")
    .single();
  if (error) {
    // 23503 = violation de contrainte d'intégrité. Cause connue de la base
    // partagée : les FK des tables d'historique Biolink ne sont pas différées
    // alors que leurs triggers écrivent AVANT l'insertion de la ligne parente
    // (section 6.0 de la migration 006). Aucune commande ne peut être créée
    // tant que ce correctif n'est pas appliqué.
    if (error.code === "23503") {
      throw new Error(
        `contrainte d'intégrité Biolink (${error.message}).\n` +
          "   → Appliquez la SECTION 6.0 de supabase/migrations/006_order_intake.sql\n" +
          "     (FK des tables d'historique Biolink à rendre différées) : sans elle,\n" +
          "     aucune commande ne peut être créée, ni dans Biolink ni ici."
      );
    }
    throw error;
  }

  const { error: itemError } = await biolink.from("order_items").insert({
    order_id: order.id,
    product_name: ORDER.productName,
    unit_price: ORDER.unitPrice,
    quantity: ORDER.quantity,
  });
  if (itemError) throw itemError;

  return { orderId: order.id, otpCode, subtotal };
}

/**
 * Mission Express de la commande. Idempotente : renvoie celle que l'admission
 * SQL a créée. Si elle est absente, c'est que la migration 006 n'est pas
 * appliquée → mode de secours explicite, jamais silencieux.
 */
async function ensureMission({ suguOrderId, distanceKm, fee }) {
  const { data: existing, error: readError } = await sugu
    .from("deliveries")
    .select("id, status, computed_fee, distance_km")
    .eq("order_id", suguOrderId)
    .order("requested_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (readError) throw readError;
  if (existing) return { mission: existing, fallback: false };

  const { data, error } = await sugu
    .from("deliveries")
    .insert({
      order_id: suguOrderId,
      distance_km: distanceKm,
      computed_fee: fee,
      status: "requested",
      payment_release_state: "held",
      cash_collected: false,
    })
    .select("id, status, computed_fee, distance_km")
    .single();
  if (error) throw error;
  return { mission: data, fallback: true };
}

/* ── Exécution ──────────────────────────────────────────────────────────── */

try {
  console.log("🧪 Création d'une commande payée de test (Sugu → Sugu Express)…\n");

  const storeId = await ensureStoreUser();
  await ensureStoreProfile(storeId);
  console.log(`✓ Boutique de test   : ${storeName} (${storeEmail})`);
  console.log(`  store_id / auth uid : ${storeId}`);

  if (process.env.SEED_ORDER_CLEAN === "1") {
    const purged = await purgePreviousTestOrders(storeId);
    console.log(`✓ Purge              : ${purged} commande(s) de test supprimée(s)`);
  }

  const customerId = await ensureCustomer(storeId);
  const addressId = await ensureAddress(customerId);
  console.log(`✓ Client             : ${CLIENT.name} ${CLIENT.phone}`);
  console.log(`  Adresse            : ${CLIENT.fullAddress} (${CLIENT_POINT.lat}, ${CLIENT_POINT.lng})`);

  // Devis serveur (BR-02/FR-05) : distance à vol d'oiseau + palier tarifaire.
  const distanceKm = haversineKm(STORE_POINT, CLIENT_POINT);
  const fee = deliveryFeeFor(distanceKm);
  if (fee === null) {
    console.error(
      `❌ Distance ${distanceKm.toFixed(2)} km hors périmètre tarifaire (> ${MAX_DISTANCE_KM} km) — ajustez CLIENT_POINT.`
    );
    process.exit(1);
  }
  console.log(
    `✓ Devis              : ${distanceKm.toFixed(2)} km → ${fee} FCFA (cash livreur), produit ${ORDER.unitPrice * ORDER.quantity} FCFA`
  );

  const { orderId, otpCode, subtotal } = await createPaidOrder({
    storeId,
    customerId,
    addressId,
    fee,
  });
  console.log(`\n✓ Commande payée     : ${orderId}`);
  console.log(`  Statut Biolink     : paid + delivery (total ${subtotal + fee} FCFA)`);

  /* ── Vérification de la chaîne de synchronisation / admission ─────────── */

  const { data: suguOrder, error: syncError } = await sugu
    .from("orders")
    .select("id, merchant_id, lat, lng, product_total, delivery_cash, merchant:merchants(id, name, lat, lng)")
    .eq("biolink_order_id", orderId)
    .maybeSingle();
  if (syncError) throw syncError;
  if (!suguOrder) {
    console.error(
      "\n❌ La commande n'a PAS été synchronisée dans app_sugu.orders.\n" +
        "   → Le trigger app_biolink.trg_sugu_sync_delivery_order est absent :\n" +
        "     exécutez supabase/migrations/001_app_sugu.sql (section 11) puis relancez."
    );
    process.exit(1);
  }
  console.log(`✓ Miroir Express     : app_sugu.orders ${suguOrder.id}`);

  const merchant = Array.isArray(suguOrder.merchant) ? suguOrder.merchant[0] : suguOrder.merchant;

  // Le GPS marchand est le prérequis du matching des deux extrémités (BR-04).
  // La migration 006 le synchronise depuis le pin boutique ; sinon on le pose
  // ici explicitement (le test reste possible, l'avertissement est visible).
  let gpsFallback = false;
  if (merchant && (merchant.lat == null || merchant.lng == null)) {
    gpsFallback = true;
    const { error: gpsError } = await sugu
      .from("merchants")
      .update({ lat: STORE_POINT.lat, lng: STORE_POINT.lng })
      .eq("id", merchant.id);
    if (gpsError) throw gpsError;
  }

  const { mission, fallback } = await ensureMission({
    suguOrderId: suguOrder.id,
    distanceKm,
    fee,
  });

  // Statut « prête » : la commande devient expédiable côté marchand, ce qui
  // reproduit l'état réel au moment où un livreur est demandé.
  const { error: readyError } = await biolink
    .from("orders")
    .update({ status: "ready" })
    .eq("id", orderId);
  if (readyError) throw readyError;

  if (fallback || gpsFallback) {
    console.log(
      "\n⚠️  Admissibilité reconstituée LOCALEMENT (migration 006 partiellement appliquée) :\n" +
        (gpsFallback ? "   · GPS marchand posé à la main (§6.2 le synchronise depuis le pin boutique)\n" : "") +
        (fallback ? "   · mission app_sugu.deliveries créée à la main (§6.3 le fait automatiquement)\n" : "") +
        "   → exécutez l'intégralité de supabase/migrations/006_order_intake.sql, puis relancez ce script."
    );
  }

  console.log("\n═══════════════════════════════════════════════════════════");
  console.log(" ✅ Commande payée prête pour le test de livraison\n");
  console.log(`   Commande Biolink   : ${orderId}`);
  console.log(`   Commande Express   : ${suguOrder.id}`);
  console.log(`   Mission Express    : ${mission.id}  (statut : ${mission.status})`);
  console.log(`   Distance / frais   : ${Number(mission.distance_km ?? distanceKm).toFixed(2)} km → ${mission.computed_fee ?? fee} FCFA`);
  console.log(`   Montant produit    : ${suguOrder.product_total ?? subtotal} FCFA (détenu jusqu'à l'OTP)`);
  console.log(`   Cash livraison     : ${suguOrder.delivery_cash ?? fee} FCFA`);
  console.log(`   OTP de livraison   : ${otpCode}   ← à saisir par le coursier`);
  console.log("\n   Parcours de test :");
  console.log("     1. npm run dev");
  console.log("     2. http://localhost:3001/login  → manager@sugu.test   (SuguExpress!2026)");
  console.log("        /company : la demande apparaît « Accepter & attribuer » (fenêtre 2 min).");
  console.log("     3. Se déconnecter → coursier@sugu.test (SuguExpress!2026)");
  console.log("        /employee : checkpoints, puis « Saisir le code client » → l'OTP ci-dessus.");
  console.log("     4. Compte org        : ssa@sugushops.com → /org  (mot de passe : `org_password`)");
  console.log("        Rapprochement des espèces : /company/settings#rapprochement");
  console.log("═══════════════════════════════════════════════════════════\n");
} catch (e) {
  console.error(
    "❌ Échec du seed commande :",
    e?.message || e,
    e?.details ? `\n   détails : ${e.details}` : "",
    e?.hint ? `\n   piste : ${e.hint}` : ""
  );
  process.exit(1);
}
