"use client";

/**
 * components/support/company-edit-dialog.tsx
 * Modification d'une société (W-01, FR-22) — dialogue natif.
 *
 * La localisation est OPTIONNELLE et repliée par défaut. Elle ne conditionne
 * jamais l'éligibilité et ne pénalise jamais une société : c'est un signal
 * faible, utilisé seulement pour départager des statistiques proches.
 */
import { useEffect, useId, useRef, useState, useTransition } from "react";
import dynamic from "next/dynamic";
import { Loader2, MapPin, X } from "lucide-react";
import { Badge, Button, Field, Input } from "@/components/ui";
import { updateCompany } from "@/lib/sugu/support/actions";
import { supportActionError } from "@/lib/sugu/support/error-text";
import type { SupportCompany } from "@/lib/sugu/support/types";

const LocationPicker = dynamic(() => import("@/components/map/location-picker"), {
  ssr: false,
  loading: () => (
    <div className="flex h-[220px] items-center justify-center rounded-2xl border border-border bg-mist text-sm text-ink-soft">
      Chargement de la carte…
    </div>
  ),
});

function parseCoordinate(raw: string): number | null {
  const normalized = raw.trim().replace(",", ".");
  if (!normalized) return null;
  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}

export default function CompanyEditDialog({
  company,
  onClose,
  onSaved,
}: {
  company: SupportCompany;
  onClose: () => void;
  onSaved: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const submittingRef = useRef(false);
  const titleId = useId();
  const baseId = useId();
  const [name, setName] = useState(company.name);
  const [manager, setManager] = useState(company.managerName ?? "");
  const [phone, setPhone] = useState(company.managerPhone ?? "");
  const [latRaw, setLatRaw] = useState(
    company.lat != null ? company.lat.toFixed(6) : ""
  );
  const [lngRaw, setLngRaw] = useState(
    company.lng != null ? company.lng.toFixed(6) : ""
  );
  const hasExistingLocation = company.lat != null && company.lng != null;
  const [showMap, setShowMap] = useState(hasExistingLocation);
  const [locationDirty, setLocationDirty] = useState(false);
  const [cleared, setCleared] = useState(false);
  const [clearArmed, setClearArmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    dialog.querySelector<HTMLInputElement>("[data-autofocus]")?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
      if (dialog.open) dialog.close();
    };
  }, []);

  function requestClose(): void {
    if (!pending) onClose();
  }

  function markLocationChanged(): void {
    setLocationDirty(true);
    setCleared(false);
    setClearArmed(false);
    setError(null);
  }

  function onMapChange(lat: number, lng: number): void {
    setLatRaw(lat.toFixed(6));
    setLngRaw(lng.toFixed(6));
    markLocationChanged();
  }

  function onClearLocation(): void {
    if (!clearArmed) {
      setClearArmed(true);
      return;
    }
    setLatRaw("");
    setLngRaw("");
    setShowMap(false);
    setLocationDirty(true);
    setCleared(true);
    setClearArmed(false);
    setError(null);
  }

  const parsedLat = parseCoordinate(latRaw);
  const parsedLng = parseCoordinate(lngRaw);
  const mapLat = parsedLat != null && parsedLng != null ? parsedLat : null;
  const mapLng = parsedLat != null && parsedLng != null ? parsedLng : null;

  function onSubmit(event: React.FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (submittingRef.current) return;
    setError(null);

    const trimmedName = name.trim();
    const trimmedManager = manager.trim();
    if (!trimmedName) {
      setError("Nom de la société requis.");
      return;
    }
    if (!trimmedManager) {
      setError("Nom du gestionnaire requis.");
      return;
    }

    const latText = latRaw.trim();
    const lngText = lngRaw.trim();
    let location: { lat: number; lng: number } | null | undefined = undefined;

    if (cleared) {
      location = null;
    } else if (!latText && !lngText) {
      if (hasExistingLocation) {
        setError("Utilisez « Effacer la localisation » pour retirer les coordonnées.");
        return;
      }
    } else if (!latText || !lngText) {
      setError("Renseignez la latitude et la longitude ensemble.");
      return;
    } else {
      const lat = parseCoordinate(latText);
      const lng = parseCoordinate(lngText);
      if (lat == null || lng == null) {
        setError("Coordonnées invalides.");
        return;
      }
      if (lat < -90 || lat > 90) {
        setError("Latitude hors limites (-90 à 90).");
        return;
      }
      if (lng < -180 || lng > 180) {
        setError("Longitude hors limites (-180 à 180).");
        return;
      }
      if (locationDirty) {
        location = {
          lat: Math.round(lat * 1_000_000) / 1_000_000,
          lng: Math.round(lng * 1_000_000) / 1_000_000,
        };
      }
    }

    submittingRef.current = true;
    startTransition(async () => {
      try {
        const result = await updateCompany(company.id, {
          companyName: trimmedName,
          managerName: trimmedManager,
          managerPhone: phone,
          ...(location !== undefined ? { location } : {}),
        });
        if (!result.ok) {
          setError(supportActionError(result.error));
          return;
        }
        onSaved();
      } catch {
        setError("Mise à jour impossible.");
      } finally {
        submittingRef.current = false;
      }
    });
  }

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        requestClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) requestClose();
      }}
      className="m-auto max-h-[90vh] w-[calc(100vw-2rem)] max-w-[44rem] overflow-y-auto rounded-3xl border border-border bg-surface p-0 text-ink shadow-lift backdrop:bg-ink/40 backdrop:backdrop-blur-[2px]"
    >
      <div className="grid gap-5 p-5 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id={titleId} className="text-h3 text-ink">
              Modifier la société
            </h2>
            <p className="mt-0.5 text-sm text-ink-soft">{company.name}</p>
          </div>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            disabled={pending}
            onClick={requestClose}
            aria-label="Fermer"
          >
            <X className="size-4" />
          </Button>
        </div>

        <form className="grid gap-5" onSubmit={onSubmit}>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Société" htmlFor={`${baseId}-name`}>
              <Input
                id={`${baseId}-name`}
                size="sm"
                required
                data-autofocus
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  setError(null);
                }}
              />
            </Field>
            <Field label="Gestionnaire" htmlFor={`${baseId}-manager`}>
              <Input
                id={`${baseId}-manager`}
                size="sm"
                required
                value={manager}
                onChange={(event) => {
                  setManager(event.target.value);
                  setError(null);
                }}
              />
            </Field>
            <Field label="WhatsApp" htmlFor={`${baseId}-phone`}>
              <Input
                id={`${baseId}-phone`}
                size="sm"
                required
                type="tel"
                value={phone}
                onChange={(event) => {
                  setPhone(event.target.value);
                  setError(null);
                }}
              />
            </Field>
          </div>

          <section className="grid gap-3 rounded-2xl border border-border bg-mist/40 p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="flex items-center gap-2 text-sm font-bold text-ink">
                  <MapPin className="size-4 text-leaf-deep" />
                  Localisation de base
                  <Badge variant="secondary">Optionnel</Badge>
                </p>
                <p className="mt-1 max-w-prose text-caption text-ink-soft">
                  Signal faible : sert seulement à départager des sociétés aux
                  statistiques proches. Une société sans localisation reste
                  éligible et n&apos;est jamais pénalisée.
                </p>
              </div>
            </div>

            {showMap ? (
              <>
                <LocationPicker
                  lat={mapLat}
                  lng={mapLng}
                  onChange={onMapChange}
                />

                <div className="grid gap-3 sm:grid-cols-2">
                  <Field
                    label="Latitude"
                    htmlFor={`${baseId}-lat`}
                    hint="Entre -90 et 90"
                  >
                    <Input
                      id={`${baseId}-lat`}
                      size="sm"
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      placeholder="12.371400"
                      value={latRaw}
                      onChange={(event) => {
                        setLatRaw(event.target.value);
                        markLocationChanged();
                      }}
                    />
                  </Field>
                  <Field
                    label="Longitude"
                    htmlFor={`${baseId}-lng`}
                    hint="Entre -180 et 180"
                  >
                    <Input
                      id={`${baseId}-lng`}
                      size="sm"
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      placeholder="-1.519700"
                      value={lngRaw}
                      onChange={(event) => {
                        setLngRaw(event.target.value);
                        markLocationChanged();
                      }}
                    />
                  </Field>
                </div>

                {cleared ? (
                  <p className="text-caption font-semibold text-destructive">
                    La localisation sera effacée à l&apos;enregistrement.
                  </p>
                ) : null}

                {hasExistingLocation || latRaw.trim() || lngRaw.trim() ? (
                  clearArmed ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-caption font-semibold text-destructive">
                        Effacer la localisation ?
                      </p>
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        disabled={pending}
                        onClick={onClearLocation}
                      >
                        Confirmer
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={pending}
                        onClick={() => setClearArmed(false)}
                      >
                        Annuler
                      </Button>
                    </div>
                  ) : (
                    <div>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={pending}
                        onClick={onClearLocation}
                        className="text-destructive hover:bg-destructive/10"
                      >
                        Effacer la localisation
                      </Button>
                    </div>
                  )
                ) : null}
              </>
            ) : (
              <div className="grid gap-2">
                {cleared ? (
                  <p className="text-caption font-semibold text-destructive">
                    La localisation sera effacée à l&apos;enregistrement.
                  </p>
                ) : null}
                <div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={pending}
                    onClick={() => {
                      setShowMap(true);
                      setError(null);
                    }}
                    className="gap-1.5"
                  >
                    <MapPin className="size-4" />
                    Ajouter une localisation
                  </Button>
                </div>
              </div>
            )}
          </section>

          {error ? (
            <p
              role="alert"
              className="rounded-xl border border-destructive/25 bg-destructive/10 px-4 py-2.5 text-xs font-semibold text-destructive"
            >
              {error}
            </p>
          ) : null}

          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" variant="forest" disabled={pending}>
              {pending ? <Loader2 className="size-4 animate-spin" /> : null}
              {pending ? "Enregistrement…" : "Enregistrer"}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={pending}
              onClick={requestClose}
            >
              Annuler
            </Button>
          </div>
        </form>
      </div>
    </dialog>
  );
}
