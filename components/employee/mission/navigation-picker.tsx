"use client";

/**
 * components/employee/mission/navigation-picker.tsx
 * Sélecteur de navigation externe (fiche contextuelle) : « Ouvrir dans
 * Google Maps » / « Ouvrir dans Waze ». Aucun fournisseur de carte n'est
 * configuré dans le projet — on ne fabrique donc PAS de carte live : la
 * navigation est déléguée à l'app préférée du coursier via des liens
 * universels (coordonnées réelles de la mission, repli sur le nom du lieu).
 */
import { useState } from "react";
import { Navigation } from "lucide-react";
import Sheet from "@/components/employee/sheet";
import { Button } from "@/components/ui";

function googleMapsUrl(lat: number | null, lng: number | null, fallbackLabel: string): string {
  const destination =
    lat != null && lng != null ? `${lat},${lng}` : encodeURIComponent(fallbackLabel);
  return `https://www.google.com/maps/dir/?api=1&destination=${destination}`;
}

function wazeUrl(lat: number | null, lng: number | null): string | null {
  if (lat == null || lng == null) return null;
  return `https://waze.com/ul?ll=${lat},${lng}&navigate=yes`;
}

export default function NavigationPicker({
  lat,
  lng,
  placeLabel,
}: {
  lat: number | null;
  lng: number | null;
  placeLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const waze = wazeUrl(lat, lng);

  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)} className="gap-1.5">
        <Navigation className="size-4" />
        Naviguer
      </Button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Y aller avec">
        <div className="grid gap-2.5">
          <a
            href={googleMapsUrl(lat, lng, placeLabel)}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-12 items-center justify-center gap-2 rounded-full bg-forest px-5 text-sm font-semibold text-white shadow-card transition-all hover:bg-forest-deep active:scale-[0.97]"
          >
            Ouvrir dans Google Maps
          </a>
          {waze ? (
            <a
              href={waze}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-h-12 items-center justify-center gap-2 rounded-full border border-border bg-surface px-5 text-sm font-semibold text-ink transition-all hover:bg-sand active:scale-[0.97]"
            >
              Ouvrir dans Waze
            </a>
          ) : null}
          <p className="pt-1 text-center text-caption text-ink-soft">
            La navigation s&apos;ouvre dans l&apos;application choisie, avec la position exacte de la mission.
          </p>
        </div>
      </Sheet>
    </>
  );
}
