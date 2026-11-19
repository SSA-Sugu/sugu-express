/**
 * scripts/seed-manager.mjs
 * Crée (ou réinitialise) un compte GESTIONNAIRE de test dans le Supabase
 * partagé : utilisateur auth + société de livraison + liaison `accounts`
 * (role='company', company_id). Imprime les identifiants à utiliser sur /login.
 *
 * Usage :
 *   node scripts/seed-manager.mjs [email] [motDePasse]
 * Variables optionnelles (sinon valeurs par défaut) :
 *   SEED_MANAGER_EMAIL, SEED_MANAGER_PASSWORD, SEED_COMPANY_NAME
 * Requis dans .env.local :
 *   NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
 *
 * ⚠️ Écrit dans la base PARTAGÉE avec Biolink. Compte de test jetable :
 *    changez le mot de passe (SEED_MANAGER_PASSWORD) en environnement réel.
 */
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

const DEFAULT_EMAIL = "manager@sugu.test";
const DEFAULT_PASSWORD = "SuguExpress!2026";
const DEFAULT_COMPANY = "Sugu Express";

/* Charge .env.local sans dépendance externe (dotenv) — n'écrase jamais une
   variable déjà présente dans process.env. */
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

const email = String(
  process.argv[2] || process.env.SEED_MANAGER_EMAIL || DEFAULT_EMAIL
)
  .trim()
  .toLowerCase();
const password = String(
  process.argv[3] || process.env.SEED_MANAGER_PASSWORD || DEFAULT_PASSWORD
);
const companyName = process.env.SEED_COMPANY_NAME || DEFAULT_COMPANY;

const supabase = createClient(url, serviceKey, {
  auth: { autoRefreshToken: false, persistSession: false },
  db: { schema: "app_sugu" },
});

async function findUserByEmail(target) {
  for (let page = 1; page <= 50; page += 1) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    const users = data?.users ?? [];
    const hit = users.find((u) => String(u.email || "").toLowerCase() === target);
    if (hit) return hit;
    if (users.length < 1000) return null;
  }
  return null;
}

async function ensureUser() {
  const { data, error } = await supabase.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (!error && data?.user) return data.user.id;

  const msg = String(error?.message || "").toLowerCase();
  if (msg.includes("already") || msg.includes("registered") || msg.includes("exist")) {
    const existing = await findUserByEmail(email);
    if (existing) {
      // Réinitialise le mot de passe et lève un éventuel drapeau de première
      // connexion : le compte de test doit ouvrir directement le dashboard.
      const { error: updErr } = await supabase.auth.admin.updateUserById(existing.id, {
        password,
        app_metadata: {
          ...(existing.app_metadata ?? {}),
          sugu_must_change_password: false,
        },
      });
      if (updErr) throw updErr;
      return existing.id;
    }
  }
  throw error || new Error("createUser a échoué");
}

async function ensureCompanyAndAccount(userId) {
  const { data: acc } = await supabase
    .from("accounts")
    .select("company_id")
    .eq("id", userId)
    .maybeSingle();

  let companyId = acc?.company_id ?? null;
  let name = companyName;

  if (!companyId) {
    // `status: 'approved'` est INDISPENSABLE : depuis la migration 005 seule une
    // société approuvée reçoit des offres de dispatch (FR-02). Les colonnes
    // historiques `per_km_rate` / `min_fee` ne sont plus renseignées : le prix
    // client est un palier fixe (BR-02, FR-06).
    const { data: comp, error } = await supabase
      .from("delivery_companies")
      .insert({
        name: companyName,
        owner_id: userId,
        contact: "+226 00 00 00 00",
        status: "approved",
        approved_at: new Date().toISOString(),
      })
      .select("id, name")
      .single();
    if (error) throw error;
    companyId = comp.id;
    name = comp.name;
  } else {
    const { data: comp } = await supabase
      .from("delivery_companies")
      .select("name")
      .eq("id", companyId)
      .maybeSingle();
    if (comp?.name) name = comp.name;
    // Ré-exécution : garantit l'éligibilité au dispatch.
    await supabase
      .from("delivery_companies")
      .update({ status: "approved", approved_at: new Date().toISOString(), suspended_at: null })
      .eq("id", companyId);
  }

  const { error: upErr } = await supabase.from("accounts").upsert(
    {
      id: userId,
      role: "company",
      company_id: companyId,
      merchant_id: null,
      employee_id: null,
    },
    { onConflict: "id" }
  );
  if (upErr) throw upErr;

  return { companyId, name };
}

/* Bbox Ouagadougou + Saaba — identique à `app_sugu.in_service_area` (005). */
const SERVICE_AREA = { min_lat: 12.2, min_lng: -1.75, max_lat: 12.55, max_lng: -1.25 };

/**
 * Déclare la zone de couverture de la société (FR-03, BR-04). Sans zone
 * couvrant À LA FOIS le retrait et la livraison, le dispatch n'envoie aucune
 * offre. Idempotent : une seule zone par (société, nom).
 */
async function ensureServiceZone(companyId) {
  const name = "Ouagadougou + Saaba";
  const { data: existing } = await supabase
    .from("company_service_zones")
    .select("id")
    .eq("company_id", companyId)
    .eq("name", name)
    .maybeSingle();
  if (existing) return existing.id;

  const { data, error } = await supabase
    .from("company_service_zones")
    .insert({ company_id: companyId, name, ...SERVICE_AREA })
    .select("id")
    .single();
  if (error) {
    console.warn(`   ⚠️  Zone de couverture non créée : ${error.message}`);
    return null;
  }
  return data.id;
}

/** Palier tarifaire client (FR-06) : 1 000 / 1 500 / 2 000 FCFA. */
function feeFor(distanceKm) {
  if (distanceKm == null || distanceKm < 8) return 1000;
  if (distanceKm < 13) return 1500;
  return 2000;
}

/**
 * Jeu de test optionnel (`SEED_DEMO_DELIVERY=1`) : crée une OFFRE à accepter
 * (parcours gestionnaire) et une LIVRAISON prête pour le code OTP (parcours
 * coursier), à partir de commandes app_sugu déjà synchronisées.
 *
 * Aucune écriture hors `app_sugu`. Les commandes proviennent de la sync
 * Biolink existante : sans commande « paid + delivery » en base, le script le
 * signale et ne crée rien (jamais de donnée fictive présentée comme réelle).
 */
async function seedDemoDeliveries(companyId) {
  const { data: orders, error: ordersError } = await supabase
    .from("orders")
    .select("id, lat, lng, recipient_name, merchant:merchants(id, name, lat, lng)")
    .order("synced_at", { ascending: false })
    .limit(20);
  if (ordersError) {
    console.warn(`   ⚠️  Commandes illisibles (${ordersError.message}) — démo ignorée.`);
    return;
  }

  const ids = (orders ?? []).map((o) => o.id);
  const { data: existing } = ids.length
    ? await supabase.from("deliveries").select("order_id").in("order_id", ids)
    : { data: [] };
  const used = new Set((existing ?? []).map((d) => d.order_id));
  const free = (orders ?? []).filter((o) => !used.has(o.id));

  if (free.length === 0) {
    console.log(
      "   ℹ️  Aucune commande Sugu libre pour la démo : passez une commande Biolink « payée + livraison », puis relancez ce script."
    );
    return;
  }

  const { data: employee } = await supabase
    .from("delivery_employees")
    .select("id, name")
    .eq("company_id", companyId)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  const now = Date.now();
  const iso = (ms) => new Date(ms).toISOString();
  const distanceKm = 6.5; // Dans le 1er palier (0–8 km) → 1 000 FCFA.
  const fee = feeFor(distanceKm);

  // 1. Offre séquentielle à accepter (W-04, FR-09) — fenêtre de 2 minutes.
  const offerOrder = free[0];
  const expiresAt = iso(now + 2 * 60_000);
  const { data: offerDelivery, error: offerError } = await supabase
    .from("deliveries")
    .insert({
      order_id: offerOrder.id,
      distance_km: distanceKm,
      computed_fee: fee,
      delivery_company_id: companyId,
      status: "pending_company_confirm",
      confirm_deadline: expiresAt,
    })
    .select("id")
    .single();
  if (offerError) {
    console.warn(`   ⚠️  Livraison « offre » non créée : ${offerError.message}`);
  } else {
    const { error: offerRowError } = await supabase.from("delivery_offers").insert({
      delivery_id: offerDelivery.id,
      company_id: companyId,
      rank: 1,
      score: 1,
      offered_at: iso(now),
      expires_at: expiresAt,
      response: "pending",
    });
    if (offerRowError) console.warn(`   ⚠️  Offre non créée : ${offerRowError.message}`);
    else console.log(`   ✓ Offre à accepter créée (livraison ${offerDelivery.id.slice(0, 8)}).`);
  }

  // 2. Livraison prête pour l'OTP : en route vers le client, paiement détenu.
  if (!employee) {
    console.log("   ℹ️  Aucun coursier : lancez `node scripts/seed-employee.mjs` pour le parcours OTP.");
    return;
  }
  const otpOrder = free[1] ?? null;
  if (!otpOrder) return;

  const { data: otpDelivery, error: otpError } = await supabase
    .from("deliveries")
    .insert({
      order_id: otpOrder.id,
      distance_km: distanceKm,
      computed_fee: fee,
      delivery_company_id: companyId,
      delivery_employee_id: employee.id,
      status: "assigned",
      confirmed_at: iso(now - 25 * 60_000),
      route_to_pickup_at: iso(now - 22 * 60_000),
      picked_up_at: iso(now - 12 * 60_000),
      route_to_client_at: iso(now - 8 * 60_000),
      payment_release_state: "held",
      cash_collected: false,
    })
    .select("id")
    .single();
  if (otpError) {
    console.warn(`   ⚠️  Livraison « OTP » non créée : ${otpError.message}`);
    return;
  }
  await supabase.from("delivery_employees").update({ available: false }).eq("id", employee.id);
  console.log(
    `   ✓ Livraison prête pour l'OTP créée pour ${employee.name} (${otpDelivery.id.slice(0, 8)}).`
  );
  console.log(
    "     → Code accepté en local : tout code à 6 chiffres, ou `SUGU_DEV_VALID_OTP` s'il est défini."
  );
}

try {
  const userId = await ensureUser();
  const { companyId, name } = await ensureCompanyAndAccount(userId);
  const zoneId = await ensureServiceZone(companyId);

  if (process.env.SEED_DEMO_DELIVERY === "1") {
    console.log("\n🧪 Jeu de démonstration (SEED_DEMO_DELIVERY=1)…");
    await seedDemoDeliveries(companyId);
  }

  console.log("\n✅ Compte gestionnaire de test prêt\n");
  console.log(`   Email      : ${email}`);
  console.log(`   Mot de passe : ${password}`);
  console.log(`   Société    : ${name}`);
  console.log(`   company_id : ${companyId}`);
  console.log(
    `   Zone       : ${zoneId ? "Ouagadougou + Saaba (couverture active)" : "NON créée — voir avertissement ci-dessus"}`
  );
  console.log(`   Rôle       : company   (auth uid ${userId})\n`);
  console.log("   → npm run dev  puis  http://localhost:3001/login\n");
  console.log(
    "   Rappel : appliquez les migrations 003 → 005 dans l'éditeur SQL Supabase (flotte, jalons, règles PRD)."
  );
  console.log(
    "   Le tableau de bord n'affiche que des données réelles : passez des commandes Biolink « payées + livraison » pour voir des offres arriver.\n"
  );
} catch (e) {
  console.error("❌ Échec du seed :", e?.message || e);
  process.exit(1);
}
