/**
 * scripts/seed-employee.mjs
 * Crée (ou réinitialise) un compte COURSIER de test dans le Supabase partagé :
 * utilisateur auth + ligne `delivery_employees` + liaison `accounts`
 * (role='employee', employee_id, company_id). Imprime les identifiants à
 * utiliser sur /login — la connexion renvoie alors vers la PWA /employee.
 *
 * Le coursier est rattaché à une société de livraison existante (pour qu'il
 * apparaisse dans la flotte du tableau de bord gestionnaire) :
 *   1. SEED_COMPANY_ID si fourni ;
 *   2. sinon la société déjà liée au compte (ré-exécution) ;
 *   3. sinon la première société trouvée ;
 *   4. sinon une société « Sugu Express » est créée (comme seed-manager).
 *
 * Usage :
 *   node scripts/seed-employee.mjs [email] [motDePasse]
 * Variables optionnelles (sinon valeurs par défaut) :
 *   SEED_EMPLOYEE_EMAIL, SEED_EMPLOYEE_PASSWORD, SEED_EMPLOYEE_NAME,
 *   SEED_COMPANY_ID, SEED_COMPANY_NAME
 * Requis dans .env.local :
 *   NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
 *
 * ⚠️ Écrit dans la base PARTAGÉE avec Biolink. Compte de test jetable :
 *    changez le mot de passe (SEED_EMPLOYEE_PASSWORD) en environnement réel.
 */
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

const DEFAULT_EMAIL = "coursier@sugu.test";
const DEFAULT_PASSWORD = "SuguExpress!2026";
const DEFAULT_NAME = "Moussa Kaboré";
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
  process.argv[2] || process.env.SEED_EMPLOYEE_EMAIL || DEFAULT_EMAIL
)
  .trim()
  .toLowerCase();
const password = String(
  process.argv[3] || process.env.SEED_EMPLOYEE_PASSWORD || DEFAULT_PASSWORD
);
const employeeName = process.env.SEED_EMPLOYEE_NAME || DEFAULT_NAME;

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
      // Réinitialise le mot de passe pour garantir que l'identifiant imprimé fonctionne.
      const { error: updErr } = await supabase.auth.admin.updateUserById(existing.id, {
        password,
      });
      if (updErr) throw updErr;
      return existing.id;
    }
  }
  throw error || new Error("createUser a échoué");
}

/** Société de rattachement du coursier (existante de préférence). */
async function ensureCompany(userId) {
  if (process.env.SEED_COMPANY_ID) {
    const { data: comp, error } = await supabase
      .from("delivery_companies")
      .select("id, name")
      .eq("id", process.env.SEED_COMPANY_ID)
      .maybeSingle();
    if (error) throw error;
    if (comp) return comp;
    console.warn(`⚠️ SEED_COMPANY_ID introuvable (${process.env.SEED_COMPANY_ID}) — repli automatique.`);
  }

  // Ré-exécution : société déjà liée au compte coursier.
  const { data: acc } = await supabase
    .from("accounts")
    .select("company_id")
    .eq("id", userId)
    .maybeSingle();
  if (acc?.company_id) {
    const { data: comp } = await supabase
      .from("delivery_companies")
      .select("id, name")
      .eq("id", acc.company_id)
      .maybeSingle();
    if (comp) return comp;
  }

  // Sinon : la première société existante (celle du seed gestionnaire, par ex.).
  const { data: first } = await supabase
    .from("delivery_companies")
    .select("id, name")
    .order("created_at", { ascending: true })
    .limit(1);
  if (first && first.length > 0) return first[0];

  // Aucune société : on en crée une (même convention que seed-manager).
  const companyName = process.env.SEED_COMPANY_NAME || DEFAULT_COMPANY;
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
  return comp;
}

/** Ligne coursier + liaison accounts (role='employee'). */
async function ensureEmployeeAndAccount(userId, companyId) {
  const { data: acc } = await supabase
    .from("accounts")
    .select("employee_id")
    .eq("id", userId)
    .maybeSingle();

  let employeeId = acc?.employee_id ?? null;

  if (employeeId) {
    // Ré-exécution : met à jour la fiche (nom, société, disponibilité).
    const { error } = await supabase
      .from("delivery_employees")
      .update({ name: employeeName, company_id: companyId, available: true, active: true })
      .eq("id", employeeId);
    if (error) throw error;
  } else {
    const { data: employee, error } = await supabase
      .from("delivery_employees")
      .insert({
        company_id: companyId,
        name: employeeName,
        contact: "+226 70 00 00 00",
        vehicle_type: "moto",
        available: true,
        active: true,
      })
      .select("id")
      .single();
    if (error) throw error;
    employeeId = employee.id;
  }

  const { error: upErr } = await supabase.from("accounts").upsert(
    {
      id: userId,
      role: "employee",
      employee_id: employeeId,
      company_id: companyId,
      merchant_id: null,
    },
    { onConflict: "id" }
  );
  if (upErr) throw upErr;

  return employeeId;
}

try {
  const userId = await ensureUser();
  const company = await ensureCompany(userId);
  const employeeId = await ensureEmployeeAndAccount(userId, company.id);

  console.log("\n✅ Compte coursier de test prêt\n");
  console.log(`   Email        : ${email}`);
  console.log(`   Mot de passe : ${password}`);
  console.log(`   Coursier     : ${employeeName}`);
  console.log(`   Société      : ${company.name}`);
  console.log(`   employee_id  : ${employeeId}`);
  console.log(`   Rôle         : employee   (auth uid ${userId})\n`);
  console.log("   → npm run dev  puis  http://localhost:3001/login  (renvoie vers /employee)\n");
  console.log(
    "   Rappel : appliquez les migrations 003 → 005 (jalons de mission, incidents typés, règles PRD)."
  );
  console.log(
    "   Le dispatch n'envoie des offres qu'aux sociétés APPROUVÉES et couvertes par une zone — relancez `seed-manager.mjs` si besoin."
  );
  console.log(
    "   En cas d'échec de lecture (base non migrée / injoignable), la PWA affiche le jeu de démo (NEXT_PUBLIC_EMPLOYEE_DEMO_FALLBACK).\n"
  );
} catch (e) {
  console.error("❌ Échec du seed :", e?.message || e);
  process.exit(1);
}
