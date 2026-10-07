/**
 * components/employee/mission/route-preview.tsx
 * Aperçu d'itinéraire de la mission active : marqueur de retrait (boutique),
 * marqueur de livraison (client), distance réelle de la mission, étape
 * courante et accès à la navigation externe. Composant serveur (affichage) —
 * la seule interaction est le sélecteur de navigation (client).
 *
 * Volontairement SANS carte live : aucun fournisseur de cartographie n'est
 * configuré dans le projet, et la spécification interdit de simuler un suivi
 * GPS. La surface reste premium et honnête.
 */
import { MapPin, Store } from "lucide-react";
import type { Mission } from "@/lib/sugu/employee/types";
import { MISSION_STEP_LABELS } from "@/lib/sugu/employee/types";
import { formatKm } from "@/lib/sugu/format";
import { Badge, Card } from "@/components/ui";
import NavigationPicker from "./navigation-picker";

export default function RoutePreview({ mission }: { mission: Mission }) {
  // Destination de navigation pertinente selon l'étape : avant la récupération
  // on va chez le marchand ; ensuite, chez le client.
  const headingToPickup = mission.step === "assigned" || mission.step === "to_pickup";
  const target = headingToPickup
    ? { lat: mission.merchantLat, lng: mission.merchantLng, label: mission.merchantName }
    : {
        lat: mission.dropLat,
        lng: mission.dropLng,
        label: `Livraison ${mission.recipientFirstName}`,
      };

  return (
    <Card className="w-full min-w-0 overflow-hidden">
      <div className="flex min-w-0 items-center justify-between gap-2 border-b border-sand px-5 py-3.5">
        <Badge variant="forest" className="max-w-full truncate gap-1.5">
          <span aria-hidden className="size-1.5 shrink-0 animate-pulse-soft rounded-full bg-leaf-bright" />
          {MISSION_STEP_LABELS[mission.step]}
        </Badge>
        {mission.distanceKm != null ? (
          <span className="shrink-0 whitespace-nowrap text-caption font-semibold text-ink-soft">{formatKm(mission.distanceKm)}</span>
        ) : null}
      </div>

      <div className="grid min-w-0 gap-0 px-5 py-4">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-leaf-soft text-leaf-deep">
            <Store className="size-5" strokeWidth={1.9} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-caption font-semibold uppercase tracking-wide text-ink-soft">Retrait</p>
            <p className="truncate text-body font-semibold text-ink">{mission.merchantName}</p>
          </div>
        </div>

        <div aria-hidden className="ml-5 flex items-center gap-2 py-1.5 pl-px">
          <span className="h-7 border-l-2 border-dashed border-sand-strong" />
        </div>

        <div className="flex min-w-0 items-center gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-forest text-white">
            <MapPin className="size-5" strokeWidth={1.9} />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-caption font-semibold uppercase tracking-wide text-ink-soft">Livraison</p>
            <p className="truncate text-body font-semibold text-ink">{mission.recipientFirstName}</p>
          </div>
        </div>
      </div>

      <div className="flex min-w-0 items-center justify-between gap-3 border-t border-sand bg-mist/60 px-5 py-3.5">
        <p className="min-w-0 flex-1 text-caption text-ink-soft">
          {headingToPickup ? "Direction le point de retrait" : "Direction le client"}
        </p>
        <NavigationPicker lat={target.lat} lng={target.lng} placeLabel={target.label} />
      </div>
    </Card>
  );
}
