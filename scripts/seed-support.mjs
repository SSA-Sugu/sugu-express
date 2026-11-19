/**
 * scripts/seed-support.mjs
 * Crée (ou réinitialise) le compte ORG de l'environnement de dev dans le
 * Supabase partagé : utilisateur auth + ligne `accounts` (role='support',
 * toutes cibles nulles). La connexion renvoie alors vers la console Support
 * `/org`.
 *
 * Ce n'est PAS un compte de test jetable : c'est le compte org principal
 * (`ssa@sugushops.com`). Le relancer réécrit son mot de passe — il est donc lu
 * depuis l'environnement, jamais laissé à une valeur par défaut.
 *
 * Usage :
 *   node scripts/seed-support.mjs [email] [motDePasse]
 * Variables optionnelles :
 *   SEED_SUPPORT_EMAIL (défaut : ssa@sugushops.com)
 *   SEED_SUPPORT_PASSWORD, sinon `org_password` du .env.local
 * Requis dans .env.local :
 *   NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, org_password
 *
 * Prérequis : migration 005 appliquée (elle autorise `role='support'` dans la
 * contrainte `accounts_single_target`).
 */
import fs from "node:fs";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

const DEFAULT_EMAIL = "ssa@sugushops.com";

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

const email = String(process.argv[2] || process.env.SEED_SUPPORT_EMAIL || DEFAULT_EMAIL)
  .trim()
  .toLowerCase();
const password = String(
  process.argv[3] || process.env.SEED_SUPPORT_PASSWORD || process.env.org_password || ""
);
if (!password) {
  console.error(
    "❌ Mot de passe manquant : renseignez `org_password` dans .env.local ou SEED_SUPPORT_PASSWORD."
  );
  process.exit(1);
}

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
      const { error: updErr } = await supabase.auth.admin.updateUserById(existing.id, { password });
      if (updErr) throw updErr;
      return existing.id;
    }
  }
  throw error || new Error("createUser a échoué");
}

try {
  const userId = await ensureUser();

  const { error } = await supabase.from("accounts").upsert(
    {
      id: userId,
      role: "support",
      merchant_id: null,
      company_id: null,
      employee_id: null,
    },
    { onConflict: "id" }
  );
  if (error) throw error;

  console.log("\n✅ Compte org prêt\n");
  console.log(`   Email        : ${email}`);
  console.log(`   Mot de passe : ${password}`);
  console.log(`   Rôle         : support   (auth uid ${userId})`);
  console.log("   Compte org principal — ce script réécrit son mot de passe.\n");
  console.log("   → npm run dev  puis  http://localhost:3001/login  (renvoie vers /org)\n");
  console.log(
    "   Prérequis : migration 005 appliquée (rôle `support` autorisé + RLS incidents).\n"
  );
} catch (e) {
  console.error("❌ Échec du seed :", e?.message || e);
  process.exit(1);
}
