/**
 * lib/sugu/geo.ts
 * Calcul de distance (haversine) et de frais de livraison.
 * Miroir TypeScript de la fonction SQL `app_sugu.haversine_km`.
 */

/** Distance à vol d'oiseau en kilomètres entre deux points GPS. */
export function haversineKm(
  lat1: number | null,
  lng1: number | null,
  lat2: number | null,
  lng2: number | null
): number | null {
  if (lat1 == null || lng1 == null || lat2 == null || lng2 == null) return null;
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.asin(Math.sqrt(a));
}

/**
 * @deprecated Le prix client est désormais un palier fixe basé sur la distance
 * marchand → client (BR-02, FR-05/06). Utiliser `deliveryFeeFor` /
 * `priceRequest` de `@/lib/sugu/rules`. Conservé uniquement pour d'éventuels
 * calculs internes de coût société ; ne détermine JAMAIS le prix client.
 *
 * Règle métier héritée : frais = distance_km × per_km_rate, plancher à min_fee.
 */
export function computeFee(
  distanceKm: number | null,
  perKmRate: number,
  minFee: number
): number {
  if (distanceKm == null) return minFee;
  return Math.max(distanceKm * perKmRate, minFee);
}

/** Arrondi monétaire entier (XOF). */
export function roundXof(n: number): number {
  return Math.round(n);
}
