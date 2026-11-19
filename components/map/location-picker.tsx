"use client";

/**
 * components/map/location-picker.tsx
 * Sélecteur de localisation de base (optionnel) — Leaflet + OpenStreetMap.
 *
 * La carte est une aide visuelle : les champs latitude/longitude du dialogue
 * restent la source de vérité et le chemin accessible. Pas de géocodage, pas
 * d'adresse, pas de GPS live.
 */
import { useEffect, useRef } from "react";
import L from "leaflet";

/** Centre par défaut : Ouagadougou. */
const DEFAULT_CENTER: L.LatLngTuple = [12.3714, -1.5197];

const MARKER_ICON = L.divIcon({
  className: "",
  html: '<span style="display:block;width:18px;height:18px;border-radius:9999px;background:#16a34a;border:3px solid #ffffff;box-shadow:0 0 0 2px rgba(6,78,59,0.35)"></span>',
  iconSize: [18, 18],
  iconAnchor: [9, 9],
});

export default function LocationPicker({
  lat,
  lng,
  onChange,
}: {
  lat: number | null;
  lng: number | null;
  onChange: (lat: number, lng: number) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const onChangeRef = useRef(onChange);
  const initialRef = useRef({ lat, lng });

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const initial = initialRef.current;
    const map = L.map(container, {
      center:
        initial.lat != null && initial.lng != null
          ? [initial.lat, initial.lng]
          : DEFAULT_CENTER,
      zoom: 13,
      scrollWheelZoom: false,
    });

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(map);

    map.on("click", (event: L.LeafletMouseEvent) => {
      onChangeRef.current(event.latlng.lat, event.latlng.lng);
    });

    mapRef.current = map;

    const resize = () => map.invalidateSize();
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(resize);
    observer?.observe(container);
    const timer = window.setTimeout(resize, 120);

    return () => {
      window.clearTimeout(timer);
      observer?.disconnect();
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (lat == null || lng == null) {
      markerRef.current?.remove();
      markerRef.current = null;
      return;
    }

    if (markerRef.current) {
      markerRef.current.setLatLng([lat, lng]);
    } else {
      const marker = L.marker([lat, lng], {
        draggable: true,
        icon: MARKER_ICON,
        bubblingMouseEvents: false,
      }).addTo(map);
      marker.on("dragend", () => {
        const position = marker.getLatLng();
        onChangeRef.current(position.lat, position.lng);
      });
      markerRef.current = marker;
    }

    map.panTo([lat, lng]);
  }, [lat, lng]);

  return (
    <div className="grid gap-2">
      <div
        ref={containerRef}
        className="h-[220px] w-full overflow-hidden rounded-2xl border border-border bg-mist"
        aria-label="Carte de localisation de la société"
      />
      <p className="text-caption text-ink-soft">
        Cliquez sur la carte ou déplacez le point. Les champs ci-dessous restent
        modifiables.
      </p>
    </div>
  );
}
