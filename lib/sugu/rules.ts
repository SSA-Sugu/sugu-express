/**
 * lib/sugu/rules.ts
 * Moteur de règles métier pures du PRD Sugu Express — tarif par paliers,
 * éligibilité géographique, périmètre de service. Miroir TypeScript des
 * helpers SQL de la migration 005 (`app_sugu.delivery_fee_for`,
 * `app_sugu.in_service_area`, `app_sugu.point_in_bbox`).
 *
 * Règles couvertes :
 *   · BR-02 / FR-05 : le prix client dépend UNIQUEMENT de la distance à vol
 *     d'oiseau marchand → client (jamais de la proximité société/coursier).
 *   · FR-06 / D-02  : paliers 1 000 / 1 500 / 2 000 FCFA, indisponible > 17,5 km.
 *   · FR-04 / BR-03 : périmètre Ouagadougou + Saaba uniquement.
 *   · W-02 / W-03   : sélection de palier sur distance NON arrondie.
 *
 * Aucune dépendance à Supabase : fonctions pures, testables unitairement.
 */
import { haversineKm } from "@/lib/sugu/geo";

/** Coordonnées GPS (lat/lng) minimales pour tout calcul. */
export interface LatLng {
  lat: number | null;
  lng: number | null;
}

/** Palier tarifaire client (FR-06, D-02). */
export interface FeeTier {
  /** Borne inférieure incluse (km). */
  minKm: number;
  /** Borne supérieure exclusive (km) ; `null` = dernière borne (≤ maxDistanceKm). */
  maxKm: number | null;
  fee: number;
  label: string;
}

/** Distance maximale march→client (au-delà : livraison indisponible). */
export const MAX_DISTANCE_KM = 17.5;

/**
 * Périmètre Ouagadougou + Saaba (bbox). Constante unique côté applicatif ;
 * identique à `app_sugu.in_service_area` (migration 005).
 */
export const SERVICE_AREA_BBOX = {
  minLat: 12.2,
  minLng: -1.75,
  maxLat: 12.55,
  maxLng: -1.25,
} as const;

/** Paliers tarifaires confirmés (FR-06, D-02). */
export const FEE_TIERS: FeeTier[] = [
  { minKm: 0, maxKm: 8, fee: 1000, label: "0 – 8 km" },
  { minKm: 8, maxKm: 13, fee: 1500, label: "8 – 13 km" },
  { minKm: 13, maxKm: MAX_DISTANCE_KM, fee: 2000, label: "13 – 17,5 km" },
];

/**
 * Frais de livraison client pour une distance à vol d'oiseau (non arrondie).
 * Retourne `null` si la distance est inconnue, négative ou > 17,5 km
 * (livraison indisponible — BR-03).
 */
export function deliveryFeeFor(distanceKm: number | null): number | null {
  if (distanceKm == null || distanceKm < 0) return null;
  if (distanceKm < 8) return 1000;
  if (distanceKm < 13) return 1500;
  if (distanceKm <= MAX_DISTANCE_KM) return 2000;
  return null;
}

/** Libellé du palier applicable (affichage) ; `null` si hors périmètre tarifaire. */
export function feeTierLabelFor(distanceKm: number | null): string | null {
  if (distanceKm == null || distanceKm < 0 || distanceKm > MAX_DISTANCE_KM) return null;
  const tier = FEE_TIERS.find((t) => {
    if (distanceKm < t.minKm) return false;
    if (t.maxKm == null) return distanceKm <= MAX_DISTANCE_KM;
    // Le dernier palier est borné à 17,5 inclus ; les autres ont une borne max exclusive.
    return t.maxKm === MAX_DISTANCE_KM ? distanceKm <= t.maxKm : distanceKm < t.maxKm;
  });
  return tier?.label ?? null;
}

/** Un point est-il dans une bbox ? (miroir de `app_sugu.point_in_bbox`). */
export function pointInBBox(
  lat: number | null,
  lng: number | null,
  minLat: number,
  minLng: number,
  maxLat: number,
  maxLng: number
): boolean {
  if (lat == null || lng == null) return false;
  return lat >= minLat && lat <= maxLat && lng >= minLng && lng <= maxLng;
}

/**
 * Un point est-il dans le périmètre Ouagadougou + Saaba ? (FR-04, BR-03)
 * Miroir de `app_sugu.in_service_area`.
 */
export function inServiceArea(lat: number | null, lng: number | null): boolean {
  return pointInBBox(
    lat,
    lng,
    SERVICE_AREA_BBOX.minLat,
    SERVICE_AREA_BBOX.minLng,
    SERVICE_AREA_BBOX.maxLat,
    SERVICE_AREA_BBOX.maxLng
  );
}

/** Distance à vol d'oiseau marchand → client (km) ; `null` si coordonnées manquantes. */
export function distanceMerchantToClient(merchant: LatLng, client: LatLng): number | null {
  return haversineKm(merchant.lat, merchant.lng, client.lat, client.lng);
}

/** Motif d'inéligibilité d'une demande de livraison. */
export type IneligibilityReason =
  | "merchant_coords_missing"
  | "client_coords_missing"
  | "merchant_out_of_area"
  | "client_out_of_area"
  | "distance_exceeded";

/** Résultat du chiffrage d'une demande de livraison (W-02). */
export interface PricedRequest {
  eligible: boolean;
  distanceKm: number | null;
  fee: number | null;
  tier: string | null;
  reason: IneligibilityReason | null;
}

/**
 * Chiffre et valide une demande de livraison selon le PRD (W-02, FR-04/05/06,
 * BR-02/03). Le prix dépend uniquement de la distance marchand → client.
 *
 * @param merchant Coordonnées du magasin marchand (Sugu settings).
 * @param client   Coordonnées du client fournies à la commande (checkout).
 */
export function priceRequest(merchant: LatLng, client: LatLng): PricedRequest {
  if (merchant.lat == null || merchant.lng == null) {
    return { eligible: false, distanceKm: null, fee: null, tier: null, reason: "merchant_coords_missing" };
  }
  if (client.lat == null || client.lng == null) {
    return { eligible: false, distanceKm: null, fee: null, tier: null, reason: "client_coords_missing" };
  }
  if (!inServiceArea(merchant.lat, merchant.lng)) {
    return { eligible: false, distanceKm: null, fee: null, tier: null, reason: "merchant_out_of_area" };
  }
  if (!inServiceArea(client.lat, client.lng)) {
    return { eligible: false, distanceKm: null, fee: null, tier: null, reason: "client_out_of_area" };
  }

  const distanceKm = distanceMerchantToClient(merchant, client);
  const fee = deliveryFeeFor(distanceKm);
  if (fee == null) {
    return { eligible: false, distanceKm, fee: null, tier: null, reason: "distance_exceeded" };
  }
  return { eligible: true, distanceKm, fee, tier: feeTierLabelFor(distanceKm), reason: null };
}

/** Libellés français des motifs d'indisponibilité (UI). */
export const INELIGIBILITY_LABELS: Record<IneligibilityReason, string> = {
  merchant_coords_missing: "Coordonnées du magasin manquantes",
  client_coords_missing: "Coordonnées du client manquantes",
  merchant_out_of_area: "Magasin hors zone (Ouagadougou / Saaba)",
  client_out_of_area: "Client hors zone (Ouagadougou / Saaba)",
  distance_exceeded: "Distance supérieure à 17,5 km — livraison indisponible",
};
