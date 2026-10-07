/**
 * lib/sugu/format.ts
 * Petits utilitaires de formatage (français, XOF) + libellés d'affichage
 * partagés entre les espaces gestionnaire et livreur.
 */
import type { VehicleType } from "@/lib/supabase/types";

/**
 * Libellés français des véhicules — source unique (FR-03). Le vélo n'est pas
 * supporté : le parc est moto, la voiture reste possible (optionnelle). Un
 * libellé inconnu retombe sur « Moto » plutôt que d'afficher une valeur brute.
 */
export const VEHICLE_LABELS: Record<VehicleType, string> = {
  moto: "Moto",
  car: "Voiture",
};

export function vehicleLabel(vehicle: VehicleType | string | null | undefined): string {
  if (vehicle === "car") return VEHICLE_LABELS.car;
  return VEHICLE_LABELS.moto;
}

/**
 * Normalisation d'un `vehicle_type` lu en base vers le domaine. Toute valeur
 * non reconnue (y compris l'ancien `velo`, ou un `null` de base non migrée)
 * retombe sur `moto` : la règle « pas de vélo » est appliquée en UN seul
 * endroit, partagée par les trois loaders qui exposent un véhicule.
 */
export function toVehicleType(vehicle: unknown): VehicleType {
  return vehicle === "car" ? "car" : "moto";
}

export function formatXof(amount: number): string {
  return `${new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 }).format(
    amount
  )} FCFA`;
}

export function formatKm(km: number | null): string {
  if (km == null) return "—";
  return `${km.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} km`;
}

export function formatDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("fr-FR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function formatTime(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleTimeString("fr-FR", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatMonth(d: Date = new Date()): string {
  return d.toLocaleDateString("fr-FR", { month: "long", year: "numeric" });
}

/** Horodatage relatif compact en français (listes : conversations, activité). */
export function formatRelative(iso: string | null): string {
  if (!iso) return "—";
  const diffMs = Date.now() - new Date(iso).getTime();
  const minutes = Math.round(diffMs / 60_000);
  if (minutes < 1) return "À l'instant";
  if (minutes < 60) return `il y a ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `il y a ${hours} h`;
  const days = Math.round(hours / 24);
  if (days === 1) return "Hier";
  if (days < 7) return `il y a ${days} j`;
  return formatDate(iso);
}

/** Identifiant court pour les cartes compactes (8 premiers caractères, majuscules). */
export function shortId(id: string): string {
  return id.slice(0, 8).toUpperCase();
}

/** Initiales (1-2 lettres) pour les avatars. */
export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
}
