/**
 * scripts/verify-ranking.mjs
 * Vérification pure du classement D-03 révisé, sans base de données.
 *
 * À lancer avant un push touchant `dispatch-ranking.ts` :
 *   npm run verify:ranking
 */
import assert from "node:assert/strict";
import {
  rankCandidates,
  PROXIMITY_RADIUS_KM,
  STATS_TIER,
} from "../lib/sugu/dispatch-ranking.ts";

function candidate(id, overrides = {}) {
  return {
    companyId: id,
    name: id,
    availableCouriers: 2,
    avgAcceptSeconds: 60,
    reliability: 0.9,
    pickupDistanceKm: null,
    ...overrides,
  };
}

// 1. Sans localisation : classement par statistiques uniquement.
{
  const ranked = rankCandidates([
    candidate("Beta", { availableCouriers: 2 }),
    candidate("Alpha", { availableCouriers: 3 }),
    candidate("Gamma", { availableCouriers: 2 }),
  ]);
  assert.deepEqual(ranked.map((c) => c.companyId), ["Alpha", "Beta", "Gamma"]);
}

// 1b. Vitesse d'acceptation : plus rapide = meilleur.
{
  const ranked = rankCandidates([
    candidate("Slow", { avgAcceptSeconds: 20 }),
    candidate("Fast", { avgAcceptSeconds: 10 }),
  ]);
  assert.deepEqual(ranked.map((c) => c.companyId), ["Fast", "Slow"]);
}

// 1c. Fiabilité : plus fiable = meilleur.
{
  const ranked = rankCandidates([
    candidate("LessReliable", { reliability: 0.5 }),
    candidate("Reliable", { reliability: 1 }),
  ]);
  assert.deepEqual(ranked.map((c) => c.companyId), ["Reliable", "LessReliable"]);
}

// 2. Statistiques égales : une localisation proche départage ; absente et
//    lointaine valent 0 et ne sont pas reléguées.
{
  const ranked = rankCandidates([
    candidate("Missing", { pickupDistanceKm: null }),
    candidate("Close", { pickupDistanceKm: 0 }),
    candidate("Far", { pickupDistanceKm: 8 }),
  ]);
  assert.equal(ranked[0].companyId, "Close");
  assert.deepEqual(ranked.slice(1).map((c) => c.companyId), ["Far", "Missing"]);
  assert.equal(ranked.find((c) => c.companyId === "Missing").proximityScore, 0);
  assert.equal(ranked.find((c) => c.companyId === "Far").proximityScore, 0);
}

// 3. Un palier statistique supérieur ne peut pas être sauté par une société
//    plus proche mais nettement moins bonne.
{
  const ranked = rankCandidates([
    candidate("HighStats", { availableCouriers: 3, pickupDistanceKm: null }),
    candidate("CloseLowStats", { availableCouriers: 2, pickupDistanceKm: 0 }),
  ]);
  assert.equal(ranked[0].companyId, "HighStats");
}

// 4. Proximité strictement positive et bornée.
{
  const ranked = rankCandidates([
    candidate("Zero", { pickupDistanceKm: 0 }),
    candidate("Half", { pickupDistanceKm: PROXIMITY_RADIUS_KM / 2 }),
    candidate("Edge", { pickupDistanceKm: PROXIMITY_RADIUS_KM }),
    candidate("Beyond", { pickupDistanceKm: PROXIMITY_RADIUS_KM + 3 }),
    candidate("Unknown", { pickupDistanceKm: null }),
  ]);
  const byId = new Map(ranked.map((c) => [c.companyId, c.proximityScore]));
  assert.equal(byId.get("Zero"), 1);
  assert.equal(byId.get("Half"), 0.5);
  assert.equal(byId.get("Edge"), 0);
  assert.equal(byId.get("Beyond"), 0);
  assert.equal(byId.get("Unknown"), 0);
}

// 5. Largeur du palier : deux scores séparés de moins de 0,02 peuvent être
//    départagés par la proximité ; un score nettement inférieur ne le peut pas.
{
  const ranked = rankCandidates(
    Array.from({ length: 21 }, (_, i) =>
      candidate(`C${String(i).padStart(2, "0")}`, {
        reliability: 0.9 + i * 0.001,
        pickupDistanceKm: i === 20 ? 5 : i === 19 ? 0 : null,
      })
    )
  );
  assert.equal(ranked[0].companyId, "C19");
  assert.ok(ranked.findIndex((c) => c.companyId === "C00") > 0);
  assert.ok(STATS_TIER > 0);
}

// 6. Égalité parfaite : ordre déterministe par nom puis identifiant.
{
  const ranked = rankCandidates([
    candidate("b", { name: "B" }),
    candidate("a", { name: "A" }),
  ]);
  assert.deepEqual(ranked.map((c) => c.companyId), ["a", "b"]);
}

console.log("ranking checks passed");
