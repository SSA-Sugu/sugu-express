/**
 * lib/sugu/dispatch-ranking.ts
 * Classement pur du dispatch (D-03 révisé).
 *
 * Règle : les statistiques d'abord. Les candidats sont groupés en paliers de
 * `STATS_TIER` (0,02) autour du meilleur score restant. À l'intérieur d'un
 * palier, une localisation PROCHE peut départager ; une localisation absente
 * ou lointaine vaut 0, exactement comme une société sans localisation.
 *
 * La proximité est donc strictement positive : elle ne retire jamais de points
 * et ne relègue jamais une société en fin de classement. Un emplacement
 * enregistré reste un signal faible (le coursier peut être ailleurs).
 *
 * Module volontairement sans dépendance Supabase : testable isolément.
 */

/** Poids relatifs des statistiques (ratios 40/20/10 conservés, somme = 1). */
export const STATS_WEIGHTS = {
  capacity: 4 / 7,
  acceptanceSpeed: 2 / 7,
  reliability: 1 / 7,
} as const;

/** Écart maximal de score statistique qu'une localisation peut compenser. */
export const STATS_TIER = 0.02;

/** Rayon au-delà duquel la localisation n'apporte plus aucun avantage. */
export const PROXIMITY_RADIUS_KM = 5;

export interface RankingCandidate {
  companyId: string;
  name: string;
  availableCouriers: number;
  avgAcceptSeconds: number | null;
  reliability: number | null;
  pickupDistanceKm: number | null;
}

/** Candidat classé avec ses métriques brutes et son score statistique. */
export interface RankedCompany {
  companyId: string;
  name: string;
  /** Score statistique normalisé (0–1). La séquence finale est donnée par l'ordre du tableau. */
  score: number;
  /** Bonus de proximité positif (0–1), 0 si distance inconnue ou ≥ 5 km. */
  proximityScore: number;
  metrics: {
    availableCouriers: number;
    pickupDistanceKm: number | null;
    avgAcceptSeconds: number | null;
    reliability: number | null;
  };
}

/**
 * Normalisation min-max. Une valeur absente ou non finie est neutre (0.5),
 * comme l'historique manquant dans le moteur existant.
 */
function normalize(values: (number | null)[]): number[] {
  const nums = values.filter((v): v is number => v != null && Number.isFinite(v));
  if (nums.length === 0) return values.map(() => 0.5);
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  if (max === min) return values.map(() => 0.5);
  return values.map((v) => {
    if (v == null || !Number.isFinite(v)) return 0.5;
    return (v - min) / (max - min);
  });
}

/** Proximité positive : 1 à 0 km, 0 à 5 km ou plus, 0 si inconnue. */
function proximityScoreFor(distanceKm: number | null): number {
  if (distanceKm == null || !Number.isFinite(distanceKm)) return 0;
  return Math.max(0, Math.min(1, 1 - distanceKm / PROXIMITY_RADIUS_KM));
}

function compareName(a: { name: string }, b: { name: string }): number {
  const an = a.name.trim().toLocaleLowerCase("fr");
  const bn = b.name.trim().toLocaleLowerCase("fr");
  if (an < bn) return -1;
  if (an > bn) return 1;
  return 0;
}

function compareId(a: { companyId: string }, b: { companyId: string }): number {
  if (a.companyId < b.companyId) return -1;
  if (a.companyId > b.companyId) return 1;
  return 0;
}

/**
 * Classe les candidats :
 *   1. paliers de statistiques (largeur `STATS_TIER`) ;
 *   2. dans un palier, proximité positive décroissante ;
 *   3. puis score statistique, nom, identifiant (déterminisme).
 */
export function rankCandidates(candidates: RankingCandidate[]): RankedCompany[] {
  if (candidates.length === 0) return [];

  const nCapacity = normalize(candidates.map((c) => c.availableCouriers));
  // Vitesse : plus rapide = meilleur (inversée).
  const nSpeed = normalize(candidates.map((c) => c.avgAcceptSeconds)).map((v) => 1 - v);
  const nReliability = normalize(candidates.map((c) => c.reliability));

  const scored = candidates.map((candidate, i) => {
    const statsScore = Math.max(
      0,
      Math.min(
        1,
        STATS_WEIGHTS.capacity * nCapacity[i] +
          STATS_WEIGHTS.acceptanceSpeed * nSpeed[i] +
          STATS_WEIGHTS.reliability * nReliability[i]
      )
    );

    return {
      companyId: candidate.companyId,
      name: candidate.name,
      score: statsScore,
      proximityScore: proximityScoreFor(candidate.pickupDistanceKm),
      metrics: {
        availableCouriers: candidate.availableCouriers,
        pickupDistanceKm: candidate.pickupDistanceKm,
        avgAcceptSeconds: candidate.avgAcceptSeconds,
        reliability: candidate.reliability,
      },
    };
  });

  let remaining = [...scored].sort(
    (a, b) => b.score - a.score || compareName(a, b) || compareId(a, b)
  );

  const ordered: RankedCompany[] = [];
  while (remaining.length > 0) {
    const best = remaining[0].score;
    // Tolérance flottante pour inclure exactement la borne du palier.
    const tier = remaining.filter((c) => c.score >= best - STATS_TIER - 1e-9);
    tier.sort(
      (a, b) =>
        b.proximityScore - a.proximityScore ||
        b.score - a.score ||
        compareName(a, b) ||
        compareId(a, b)
    );
    ordered.push(...tier);

    const tierSet = new Set(tier);
    remaining = remaining.filter((c) => !tierSet.has(c));
  }

  return ordered;
}
