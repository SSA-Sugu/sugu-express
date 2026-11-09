/**
 * scripts/verify-cod-courier-link.mjs
 * Vérifie les règles pures du lien de paiement COD remis au coursier dès
 * l'affectation (`lib/sugu/employee/cod-link.ts`) : quand il est remis, quand
 * il disparaît, et la construction sûre de l'URL.
 *
 * Usage : node --experimental-strip-types scripts/verify-cod-courier-link.mjs
 */
import assert from "node:assert/strict";
import { buildCodPaymentUrl, codLinkStage } from "../lib/sugu/employee/cod-link.ts";

const ORDER = "0b8f6b1e-6d8e-4c53-9f0a-3a2c1d4e5f60";
let checks = 0;
const ok = (fn) => {
  fn();
  checks += 1;
};

console.log("▶ Lien de paiement COD remis au coursier");

/* ── Quand le lien est remis ─────────────────────────────── */
const COD = { isCod: true, paymentReference: null };
for (const step of ["assigned", "to_pickup", "picked_up", "to_client"]) {
  ok(() => assert.equal(codLinkStage({ step, ...COD }), "on_route", `lien remis dès l'affectation (${step})`));
}
ok(() => assert.equal(codLinkStage({ step: "delivered", ...COD }), "delivered"));
for (const step of ["blocked", "returned", "cancelled"]) {
  ok(() => assert.equal(codLinkStage({ step, ...COD }), null, `pas de lien si ${step}`));
}

/* ── Quand il disparaît ──────────────────────────────────── */
ok(() => assert.equal(codLinkStage({ step: "to_client", isCod: false, paymentReference: null }), null, "commande non COD"));
ok(() => assert.equal(codLinkStage({ step: "delivered", isCod: true, paymentReference: "LDC-123" }), null, "déjà réglée par lien"));
ok(() => assert.equal(codLinkStage({ step: "delivered", isCod: true, paymentReference: "CASH-REMITTED-2611091200" }), null, "espèces remises au marchand"));

/* ── Construction de l'URL ───────────────────────────────── */
const PROD = { baseUrl: "https://biolink.example.com", production: true };
ok(() => assert.equal(buildCodPaymentUrl(ORDER, PROD), `https://biolink.example.com/cod-pay/${ORDER}`));
ok(() => assert.equal(buildCodPaymentUrl(ORDER, { ...PROD, baseUrl: "https://biolink.example.com/app/" }), `https://biolink.example.com/cod-pay/${ORDER}`, "chemin de la base ignoré"));
ok(() => assert.equal(buildCodPaymentUrl(ORDER, { baseUrl: "http://localhost:3000", production: false }), `http://localhost:3000/cod-pay/${ORDER}`, "http toléré hors production"));
ok(() => assert.equal(buildCodPaymentUrl(ORDER, { baseUrl: "http://biolink.example.com", production: true }), null, "http refusé en production"));
ok(() => assert.equal(buildCodPaymentUrl(ORDER, { baseUrl: undefined, production: true }), null, "base absente"));
ok(() => assert.equal(buildCodPaymentUrl(ORDER, { baseUrl: "pas une url", production: true }), null, "base invalide"));
ok(() => assert.equal(buildCodPaymentUrl("../../admin", PROD), null, "identifiant non UUID refusé"));
ok(() => assert.equal(buildCodPaymentUrl(null, PROD), null, "identifiant absent"));

console.log(`✅ ${checks} vérifications passées`);
