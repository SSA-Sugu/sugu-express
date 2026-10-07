"use client";

/**
 * components/support/incidents-view.tsx
 * File d'incidents du Support Sugu (FR-15, BR-12/13, « minimal Support
 * resolution is MVP scope »).
 *
 * Deux résolutions seulement, toutes deux auditées (acteur + motif obligatoire) :
 *   · OTP épuisé   → libérer le paiement produit (BR-10) ou le bloquer (BR-13) ;
 *   · retour marchand → confirmer la réception physique (BR-12).
 * Les autres incidents sont en lecture seule : ils restent la trace du terrain.
 */
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Ban, Check, Loader2, ShieldCheck, Undo2 } from "lucide-react";
import { Badge, Button, Card, Input } from "@/components/ui";
import { confirmMerchantReturnReceived, resolveOtpIncident } from "@/lib/sugu/support/actions";
import { INCIDENT_TYPE_LABELS } from "@/lib/sugu/employee/types";
import { DELIVERY_STATUS_LABELS } from "@/types/sugu";
import { formatRelative } from "@/lib/sugu/format";
import type { SupportIncident } from "@/lib/sugu/support/types";

const PAYMENT_LABELS: Record<string, string> = {
  held: "Paiement détenu",
  released: "Paiement libéré",
  blocked: "Paiement bloqué",
};

export default function IncidentsView({ incidents }: { incidents: SupportIncident[] }) {
  const router = useRouter();
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; type: "success" | "error" } | null>(null);
  const [pending, startTransition] = useTransition();

  function run(incident: SupportIncident, action: "release" | "block" | "confirm-return"): void {
    const reason = (reasons[incident.id] ?? "").trim();
    setMessage(null);
    if (action !== "confirm-return" && !reason) {
      setMessage({ text: "Un motif de résolution est obligatoire.", type: "error" });
      return;
    }

    setBusyId(incident.id);
    startTransition(async () => {
      const result =
        action === "confirm-return"
          ? await confirmMerchantReturnReceived(incident.deliveryId)
          : await resolveOtpIncident(incident.deliveryId, { decision: action, reason });
      setBusyId(null);
      if (!result.ok) {
        setMessage({
          text: result.error === "forbidden" ? "Session expirée — reconnectez-vous." : result.error,
          type: "error",
        });
        return;
      }
      setMessage({ text: "Incident résolu et journalisé.", type: "success" });
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-4">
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

      {incidents.map((incident) => {
        const isBusy = busyId === incident.id || pending;
        return (
          <Card key={incident.id} className="grid gap-4 p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-ink">
                  {INCIDENT_TYPE_LABELS[incident.incidentType]}
                  <span className="rounded-md bg-sand px-2 py-0.5 font-mono text-xs font-bold text-ink-soft">
                    {incident.orderRef}
                  </span>
                </p>
                <p className="mt-1 text-caption text-ink-soft">
                  {incident.companyName ?? "Société inconnue"} · {incident.courierName ?? "Coursier"} ·{" "}
                  {formatRelative(incident.createdAt)}
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <Badge variant={incident.awaitingOtpDecision ? "destructive" : "warning"}>
                  {DELIVERY_STATUS_LABELS[incident.deliveryStatus] ?? incident.deliveryStatus}
                </Badge>
                <span className="text-caption font-semibold text-ink-soft">
                  {PAYMENT_LABELS[incident.paymentReleaseState] ?? incident.paymentReleaseState}
                </span>
              </div>
            </div>

            <dl className="grid grid-cols-1 gap-1.5 text-caption text-ink-soft sm:grid-cols-2">
              <div className="flex gap-1.5">
                <dt className="font-semibold">Marchand :</dt>
                <dd className="truncate text-ink">{incident.merchantName ?? "—"}</dd>
              </div>
              <div className="flex gap-1.5">
                <dt className="font-semibold">Client :</dt>
                <dd className="truncate text-ink">{incident.recipientName ?? "—"}</dd>
              </div>
              <div className="flex gap-1.5">
                <dt className="font-semibold">Tentatives OTP :</dt>
                <dd className="tabular-nums text-ink">{incident.otpAttempts}</dd>
              </div>
              <div className="flex gap-1.5">
                <dt className="font-semibold">Retour :</dt>
                <dd className="text-ink">
                  {incident.returnedAt ? `signalé ${formatRelative(incident.returnedAt)}` : "—"}
                  {incident.merchantConfirmedAt ? " · réception confirmée" : ""}
                </dd>
              </div>
            </dl>

            {incident.note ? (
              <p className="rounded-2xl bg-mist px-4 py-3 text-caption text-ink">{incident.note}</p>
            ) : null}

            <IncidentAction
              incident={incident}
              reason={reasons[incident.id] ?? ""}
              isBusy={isBusy}
              onReason={(value) => setReasons((prev) => ({ ...prev, [incident.id]: value }))}
              onRun={run}
            />
          </Card>
        );
      })}
    </div>
  );
}

/** Actions proposées selon l'état RÉEL de l'incident (jamais un flag d'UI). */
function IncidentAction({
  incident,
  reason,
  isBusy,
  onReason,
  onRun,
}: {
  incident: SupportIncident;
  reason: string;
  isBusy: boolean;
  onReason: (value: string) => void;
  onRun: (incident: SupportIncident, action: "release" | "block" | "confirm-return") => void;
}) {
  if (incident.awaitingOtpDecision) {
    return (
      <div className="grid gap-3 rounded-2xl border border-destructive/20 bg-destructive/5 p-4">
        <p className="text-caption font-semibold text-destructive">
          OTP épuisé : le paiement du marchand est détenu. Décidez explicitement — le motif est
          journalisé (BR-13).
        </p>
        <Input
          aria-label="Motif de la décision Support"
          placeholder="Ex. : client joint par téléphone, identité confirmée…"
          value={reason}
          disabled={isBusy}
          maxLength={500}
          onChange={(event) => onReason(event.target.value)}
        />
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="forest"
            disabled={isBusy}
            onClick={() => onRun(incident, "release")}
            className="gap-1.5"
          >
            {isBusy ? <Loader2 className="size-4 animate-spin" /> : <ShieldCheck className="size-4" />}
            Libérer le paiement
          </Button>
          <Button
            size="sm"
            variant="destructive"
            disabled={isBusy}
            onClick={() => onRun(incident, "block")}
            className="gap-1.5"
          >
            <Ban className="size-4" />
            Bloquer le paiement
          </Button>
        </div>
      </div>
    );
  }

  if (incident.awaitingMerchantConfirm) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-mist/50 p-4">
        <p className="text-caption font-semibold text-ink-soft">
          Retour signalé : confirmez la réception physique par le marchand.
        </p>
        <Button
          size="sm"
          variant="forest"
          disabled={isBusy}
          onClick={() => onRun(incident, "confirm-return")}
          className="gap-1.5"
        >
          {isBusy ? <Loader2 className="size-4 animate-spin" /> : <Undo2 className="size-4" />}
          Confirmer la réception
        </Button>
      </div>
    );
  }

  return (
    <p className="flex items-center gap-2 rounded-2xl bg-mist px-4 py-3 text-caption text-ink-soft">
      <Check className="size-3.5 shrink-0" />
      Incident suivi par la société — aucune action Support requise.
    </p>
  );
}
