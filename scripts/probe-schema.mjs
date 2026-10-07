/**
 * TEMP read-only discovery — deleted after use.
 * Fetches the PostgREST OpenAPI root for app_biolink to learn the columns of
 * orders / addresses / customers (needed to insert valid parent rows).
 */
import fs from "node:fs";
import path from "node:path";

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
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = val;
  }
}
loadEnvLocal();

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

const res = await fetch(`${url}/rest/v1/`, {
  headers: {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    "Accept-Profile": "app_biolink",
  },
});
const spec = await res.json();
const defs = spec.definitions ?? {};
console.log("definition keys:", Object.keys(defs).join(", "));
for (const [key, def] of Object.entries(defs)) {
  if (def?.enum) console.log(`ENUM ${key}:`, JSON.stringify(def.enum));
}
for (const table of ["orders", "addresses", "customers"]) {
  const props = defs[table]?.properties ?? {};
  const required = defs[table]?.required ?? [];
  console.log(`\n=== app_biolink.${table} ===`);
  console.log("required:", JSON.stringify(required));
  for (const [col, meta] of Object.entries(props)) {
    console.log(`  ${col}: ${meta.type}${meta.format ? "/" + meta.format : ""} ${meta.description ? "desc=" + meta.description : ""}`);
  }
}
