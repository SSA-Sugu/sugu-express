"use client";

/**
 * components/company/demands-list.tsx
 * File des demandes de livraison EN ATTENTE D'UNE RÉPONSE DE LA SOCIÉTÉ.
 * Le dispatch est séquentiel : une offre est adressée à une seule société, avec
 * une fenêtre de réponse `platform_settings.offer_window_minutes` (2 min,
 * FR-08, BR-05). Le gestionnaire accepte puis attribue un coursier disponible
 * en une seule action (affectation contraignante — D-04), ou refuse : la
 * demande repart au rang suivant. À l'expiration, l'offre est retirée
 * automatiquement (balayage paresseux côté serveur).
 */
import { useEffect, useState } from "react";
import { AlertCircle, Check, Clock, MapPin, Phone, Route, Store, X } from "lucide-react";
import { Button } from "@/components/ui";
import { formatKm, formatTime, formatXof, shortId } from "@/lib/sugu/format";
import { assignCourier, declineRequest } from "@/lib/sugu/manager/actions";
import type { DeliveryRequest } from "@/lib/sugu/manager/types";

export interface AvailableEmployee {
  id: string;
  name: string;
  vehicle: string;
}

/** Durée restante littérale (« 4 min 05 s ») — jamais négative. */
function formatRemaining(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  if (minutes === 0) return `${seconds} s`;
  return `${minutes} min ${String(seconds).padStart(2, "0")} s`;
}

export default function DemandsList({
  requests,
  availableEmployees,
}: {
  requests: DeliveryRequest[];
  availableEmployees: AvailableEmployee[];
}) {
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; type: "success" | "error" } | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, []);

  async function handleAccept(requestId: string) {
    const employeeId = selected[requestId] || availableEmployees[0]?.id;
    if (!employeeId) {
      setMessage({ text: "Veuillez sélectionner un coursier disponible.", type: "error" });
      return;
    }
    setBusyId(requestId);
    setMessage(null);
    const res = await assignCourier(requestId, employeeId);
    setBusyId(null);
    if (!res.ok) {
      setMessage({
        text: res.error === "expired" ? "Cette demande a expiré." : "Impossible d'attribuer la course.",
        type: "error",
      });
    } else {
      window.location.reload();
    }
  }

  async function handleDecline(requestId: string) {
    setBusyId(requestId);
    setMessage(null);
    const res = await declineRequest(requestId);
    setBusyId(null);
    if (!res.ok) {
      setMessage({ text: "Erreur lors du refus de la demande.", type: "error" });
    } else {
      window.location.reload();
    }
  }

  return (
    <div className="flex flex-col gap-3">
      {message ? (
        <div
          role="alert"
          className={`flex items-center gap-2 rounded-2xl border p-3.5 text-sm font-medium ${
            message.type === "error"
              ? "border-destructive/20 bg-destructive/10 text-destructive"
              : "border-emerald-200 bg-emerald-50 text-emerald-800"
          }`}
        >
          <AlertCircle className="size-4 shrink-0" />
          <span>{message.text}</span>
        </div>
      ) : null}

      <ul className="flex flex-col gap-3.5">
        {requests.map((req) => {
          const ttl = req.confirmDeadline ? new Date(req.confirmDeadline).getTime() - now : null;
          const expired = ttl !== null && ttl <= 0;
          const isBusy = busyId === req.id;

          return (
            <li
              key={req.id}
              className="flex flex-col gap-4 rounded-3xl border border-border bg-surface p-5 shadow-card transition-all hover:shadow-lift sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex min-w-0 flex-1 flex-col gap-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-md bg-sand px-2 py-0.5 font-mono text-xs font-bold text-ink-soft">
                    #{shortId(req.orderRef)}
                  </span>
                  {ttl !== null ? (
                    expired ? (
                      <span className="flex items-center gap-1 rounded-full bg-destructive/10 px-2.5 py-0.5 text-caption font-semibold text-destructive">
                        <AlertCircle className="size-3" />
                        Demande expirée
                      </span>
                    ) : (
                      <span className="flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-0.5 text-caption font-semibold text-primary">
                        <Clock className="size-3" />
                        Réponse avant {formatRemaining(ttl)}
                      </span>
                    )
                  ) : null}
                  <span className="text-sm font-bold tabular-nums text-forest">
                    {formatXof(req.fee)}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-1.5 text-sm sm:grid-cols-2">
                  <div className="flex items-center gap-1.5 truncate text-ink">
                    <Store className="size-4 shrink-0 text-primary" />
                    <span className="font-medium">Retrait :</span>
                    <span className="truncate">{req.merchantName}</span>
                  </div>
                  <div className="flex items-center gap-1.5 truncate text-ink">
                    <MapPin className="size-4 shrink-0 text-accent" />
                    <span className="font-medium">Livraison :</span>
                    <span className="truncate">{req.recipientName}</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-soft">
                  {req.recipientPhone ? (
                    <span className="flex items-center gap-1 tabular-nums">
                      <Phone className="size-3 text-primary" />
                      {req.recipientPhone}
                    </span>
                  ) : null}
                  {req.distanceKm != null ? (
                    <span className="flex items-center gap-1 tabular-nums">
                      <Route className="size-3 text-primary" />
                      {formatKm(req.distanceKm)}
                    </span>
                  ) : null}
                  <span className="flex items-center gap-1">
                    <Clock className="size-3 text-primary" />
                    Demandée à {formatTime(req.requestedAt)}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                {availableEmployees.length > 0 ? (
                  <select
                    aria-label={`Attribuer la course ${shortId(req.orderRef)} à un coursier`}
                    className="h-10 rounded-xl border border-input bg-surface px-3 text-caption font-medium text-ink focus-visible:border-primary focus-visible:outline-none"
                    value={selected[req.id] || availableEmployees[0].id}
                    disabled={isBusy}
                    onChange={(e) => setSelected((prev) => ({ ...prev, [req.id]: e.target.value }))}
                  >
                    {availableEmployees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        Attribuer à {emp.name} ({emp.vehicle})
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="text-caption font-medium text-destructive">
                    Aucun coursier disponible
                  </span>
                )}

                <Button
                  size="sm"
                  disabled={isBusy || expired || availableEmployees.length === 0}
                  onClick={() => handleAccept(req.id)}
                  className="gap-1.5"
                >
                  <Check className="size-4" />
                  Accepter &amp; attribuer
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={isBusy || expired}
                  onClick={() => handleDecline(req.id)}
                  className="text-destructive hover:bg-destructive/10"
                >
                  <X className="size-4" />
                  Refuser
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
