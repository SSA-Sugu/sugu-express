"use client";

/**
 * components/support/dispute-card.tsx
 * Dossier de litige du Support (FR-15, BR-10/12/13). Le dev principal ET les
 * admins support peuvent : prendre en charge, joindre les parties par WhatsApp,
 * noter, puis résoudre — toujours avec un motif et l'acteur enregistré.
 *
 * Trois voies de résolution, choisies selon l'état RÉEL du dossier (jamais un
 * flag d'UI) :
 *   · OTP épuisé      → libérer ou bloquer le paiement produit (BR-10/13) ;
 *   · retour marchand → confirmer la réception physique (BR-12) ;
 *   · tout autre litige → clore avec une issue + un motif.
 */
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Ban,
  Check,
  ChevronDown,
  Hand,
  Loader2,
  Phone,
  Send,
  ShieldCheck,
  Undo2,
  Undo,
} from "lucide-react";
import { Badge, Button, Card, Input, Select } from "@/components/ui";
import WhatsAppLink from "@/components/support/whatsapp-link";
import {
  addIncidentNote,
  claimIncident,
  confirmMerchantReturnReceived,
  resolveIncident,
  resolveOtpIncident,
  unclaimIncident,
} from "@/lib/sugu/support/actions";
import { RESOLUTION_KIND_LABELS, type IncidentResolution, type SupportIncident } from "@/lib/sugu/support/types";
import { disputeContactMessage, formatPhoneDisplay, normalizePhone } from "@/lib/sugu/support/whatsapp";
import { INCIDENT_TYPE_LABELS } from "@/lib/sugu/employee/types";
import { DELIVERY_STATUS_LABELS } from "@/types/sugu";
import { formatDate, formatRelative, formatTime, formatXof } from "@/lib/sugu/format";
import { cn } from "@/lib/utils";

const PAYMENT_LABELS: Record<string, string> = {
  held: "Paiement détenu",
  released: "Paiement libéré",
  blocked: "Paiement bloqué",
};

const RESOLUTION_CHOICES: IncidentResolution["kind"][] = ["resolved", "no_action", "founded"];

type Feedback = { text: string; type: "success" | "error" } | null;
type ActionResult = { ok: true } | { ok: false; error: string };

interface TimelineRow {
  key: string;
  label: string;
  by: string | null;
  at: string;
  tone: "start" | "event" | "note" | "end";
}

/** Chronologie affichée : ouverture terrain + journal + clôture (reconstituée si besoin). */
function buildTimeline(incident: SupportIncident): TimelineRow[] {
  const rows: TimelineRow[] = [
    {
      key: "opened",
      label: `Signalé par le coursier${incident.courierName ? ` ${incident.courierName}` : ""} — ${INCIDENT_TYPE_LABELS[incident.incidentType]}`,
      by: null,
      at: incident.createdAt,
      tone: "start",
    },
  ];
  incident.timeline.forEach((event) =>
    rows.push({
      key: event.id,
      label: event.summary,
      by: event.actorName,
      at: event.createdAt,
      tone: event.action === "dispute.note" ? "note" : /^dispute\.(resolve|payment_|return_)/.test(event.action) ? "end" : "event",
    })
  );
  // Litiges clos avant la migration 012 : pas d'entrée de journal, on reconstitue.
  const hasEnd = rows.some((row) => row.tone === "end");
  if (incident.resolvedAt && !hasEnd) {
    rows.push({
      key: "resolved",
      label: incident.resolutionNote ?? "Résolu",
      by: incident.resolvedByName,
      at: incident.resolvedAt,
      tone: "end",
    });
  }
  return rows.sort((a, b) => a.at.localeCompare(b.at));
}

export default function DisputeCard({
  incident,
  currentUserId,
  isOwner,
  canReleasePayment,
  defaultOpen = false,
}: {
  incident: SupportIncident;
  currentUserId: string;
  isOwner: boolean;
  canReleasePayment: boolean;
  defaultOpen?: boolean;
}) {
  const router = useRouter();
  const [expanded, setExpanded] = useState(defaultOpen);
  const [reason, setReason] = useState("");
  const [kind, setKind] = useState<IncidentResolution["kind"]>("resolved");
  const [note, setNote] = useState("");
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [pending, startTransition] = useTransition();

  const isResolved = incident.incidentStatus === "resolved";
  const mine = incident.claimedById === currentUserId;
  const claimedByOther = Boolean(incident.claimedById) && !mine;
  const timeline = buildTimeline(incident);

  function exec(task: () => Promise<ActionResult>, successText: string, onSuccess?: () => void): void {
    setFeedback(null);
    startTransition(async () => {
      const result = await task();
      if (!result.ok) {
        setFeedback({
          text: result.error === "forbidden" ? "Action non autorisée ou session expirée." : result.error,
          type: "error",
        });
        return;
      }
      setFeedback({ text: successText, type: "success" });
      onSuccess?.();
      router.refresh();
    });
  }

  function requireReason(): string | null {
    const value = reason.trim();
    if (!value) {
      setFeedback({ text: "Un motif de résolution est obligatoire.", type: "error" });
      return null;
    }
    return value;
  }

  function onResolve(): void {
    const value = requireReason();
    if (!value) return;
    exec(() => resolveIncident(incident.id, { kind, reason: value }), "Litige résolu et journalisé.", () => setReason(""));
  }

  function onPayment(decision: "release" | "block"): void {
    const value = requireReason();
    if (!value) return;
    exec(
      () => resolveOtpIncident(incident.deliveryId, { decision, reason: value }),
      decision === "release" ? "Paiement libéré et journalisé." : "Paiement bloqué et journalisé.",
      () => setReason("")
    );
  }

  function onNote(): void {
    const value = note.trim();
    if (!value) {
      setFeedback({ text: "Écrivez une note avant d'enregistrer.", type: "error" });
      return;
    }
    exec(() => addIncidentNote(incident.id, value), "Note ajoutée à l'historique.", () => setNote(""));
  }

  const typeLabel = INCIDENT_TYPE_LABELS[incident.incidentType];
  const parties = [
    { key: "company" as const, label: "Société", name: incident.companyName, phone: incident.companyPhone },
    { key: "courier" as const, label: "Coursier", name: incident.courierName, phone: incident.courierPhone },
    { key: "merchant" as const, label: "Marchand", name: incident.merchantName, phone: incident.merchantPhone },
    { key: "client" as const, label: "Client", name: incident.recipientName, phone: incident.recipientPhone },
  ];

  return (
    <Card className="overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((value) => !value)}
        aria-expanded={expanded}
        className="flex w-full flex-wrap items-start justify-between gap-3 p-5 text-left transition-colors hover:bg-mist/60 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/30"
      >
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-ink">
            {typeLabel}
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
          {isResolved ? (
            <Badge variant="success">
              {incident.resolutionKind ? RESOLUTION_KIND_LABELS[incident.resolutionKind] : "Résolu"}
            </Badge>
          ) : incident.awaitingOtpDecision ? (
            <Badge variant="destructive">Décision paiement</Badge>
          ) : incident.awaitingMerchantConfirm ? (
            <Badge variant="warning">Retour à confirmer</Badge>
          ) : null}
          {!isResolved ? (
            mine ? (
              <Badge variant="accent">Mon dossier</Badge>
            ) : incident.claimedByName ? (
              <Badge variant="outline">{incident.claimedByName}</Badge>
            ) : (
              <Badge variant="secondary">Non pris en charge</Badge>
            )
          ) : null}
          <ChevronDown className={cn("size-4 text-ink-soft transition-transform", expanded && "rotate-180")} />
        </div>
      </button>

      {expanded ? (
        <div className="grid gap-5 border-t border-border p-5">
          {feedback ? (
            <div
              role="alert"
              className={cn(
                "flex items-center gap-2 rounded-2xl border p-3.5 text-sm font-medium",
                feedback.type === "error"
                  ? "border-destructive/20 bg-destructive/10 text-destructive"
                  : "border-emerald-200 bg-emerald-50 text-emerald-800"
              )}
            >
              <AlertCircle className="size-4 shrink-0" />
              <span>{feedback.text}</span>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={incident.awaitingOtpDecision ? "destructive" : "secondary"}>
              {DELIVERY_STATUS_LABELS[incident.deliveryStatus] ?? incident.deliveryStatus}
            </Badge>
            <span className="text-caption font-semibold text-ink-soft">
              {PAYMENT_LABELS[incident.paymentReleaseState] ?? incident.paymentReleaseState}
            </span>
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
              <dt className="font-semibold">Frais de livraison :</dt>
              <dd className="tabular-nums text-ink">
                {incident.deliveryFee != null ? formatXof(incident.deliveryFee) : "—"}
              </dd>
            </div>
            <div className="flex gap-1.5">
              <dt className="font-semibold">Tentatives OTP :</dt>
              <dd className="tabular-nums text-ink">{incident.otpAttempts}</dd>
            </div>
            <div className="flex gap-1.5 sm:col-span-2">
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

          {/* Joindre les parties — depuis le numéro WhatsApp Business du support */}
          <div className="grid gap-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-ink-soft">Joindre les parties</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {parties.map((party) => {
                const digits = normalizePhone(party.phone);
                return (
                  <div
                    key={party.key}
                    className="flex items-center justify-between gap-2 rounded-2xl border border-border bg-surface px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-ink-soft">{party.label}</p>
                      <p className="truncate text-sm font-semibold text-ink">{party.name ?? "—"}</p>
                      <p className="truncate text-caption text-ink-soft">
                        {digits ? formatPhoneDisplay(digits) : "Numéro indisponible"}
                      </p>
                    </div>
                    {digits ? (
                      <div className="flex shrink-0 items-center gap-1.5">
                        <WhatsAppLink
                          phone={digits}
                          text={disputeContactMessage({
                            party: party.key,
                            orderRef: incident.orderRef,
                            incidentLabel: typeLabel,
                          })}
                        />
                        <a
                          href={`tel:+${digits}`}
                          aria-label={`Appeler ${party.label}`}
                          className="flex size-8 items-center justify-center rounded-full border border-border bg-surface text-ink transition-all hover:bg-sand active:scale-95"
                        >
                          <Phone className="size-3.5" />
                        </a>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Prise en charge */}
          {!isResolved ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-mist/50 px-4 py-3">
              <p className="text-caption font-semibold text-ink-soft">
                {mine
                  ? "Vous gérez ce dossier."
                  : incident.claimedByName
                    ? `Pris en charge par ${incident.claimedByName} ${formatRelative(incident.claimedAt)}.`
                    : "Personne ne gère ce dossier pour l'instant."}
              </p>
              <div className="flex flex-wrap gap-2">
                {!mine && (!claimedByOther || isOwner) ? (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={pending}
                    onClick={() => exec(() => claimIncident(incident.id), "Dossier pris en charge.")}
                    className="gap-1.5"
                  >
                    <Hand className="size-4" />
                    {claimedByOther ? "Reprendre le dossier" : "Prendre en charge"}
                  </Button>
                ) : null}
                {incident.claimedById && (mine || isOwner) ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={pending}
                    onClick={() => exec(() => unclaimIncident(incident.id), "Dossier remis en file.")}
                    className="gap-1.5"
                  >
                    <Undo className="size-4" />
                    Remettre en file
                  </Button>
                ) : null}
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-caption text-emerald-900">
              <p className="font-semibold">
                {incident.resolutionKind ? RESOLUTION_KIND_LABELS[incident.resolutionKind] : "Résolu"}
                {incident.resolvedByName ? ` par ${incident.resolvedByName}` : ""} · {formatDate(incident.resolvedAt)}{" "}
                {formatTime(incident.resolvedAt)}
              </p>
              {incident.resolutionNote ? <p className="mt-1">{incident.resolutionNote}</p> : null}
            </div>
          )}

          {/* Résolution selon l'état réel du dossier */}
          {!isResolved ? (
            incident.awaitingOtpDecision ? (
              <div className="grid gap-3 rounded-2xl border border-destructive/20 bg-destructive/5 p-4">
                <p className="text-caption font-semibold text-destructive">
                  OTP épuisé : le paiement du marchand est détenu. Décidez explicitement — le motif est journalisé
                  (BR-13).
                </p>
                <Input
                  aria-label="Motif de la décision Support"
                  placeholder="Ex. : client joint par téléphone, identité confirmée…"
                  value={reason}
                  disabled={pending}
                  maxLength={500}
                  onChange={(event) => setReason(event.target.value)}
                />
                {canReleasePayment ? (
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="forest" disabled={pending} onClick={() => onPayment("release")} className="gap-1.5">
                      {pending ? <Loader2 className="size-4 animate-spin" /> : <ShieldCheck className="size-4" />}
                      Libérer le paiement
                    </Button>
                    <Button size="sm" variant="destructive" disabled={pending} onClick={() => onPayment("block")} className="gap-1.5">
                      <Ban className="size-4" />
                      Bloquer le paiement
                    </Button>
                  </div>
                ) : (
                  <p className="text-caption text-ink-soft">
                    Seul le dev principal peut libérer ou bloquer un paiement : ajoutez vos notes au dossier.
                  </p>
                )}
              </div>
            ) : incident.awaitingMerchantConfirm ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-mist/50 p-4">
                <p className="text-caption font-semibold text-ink-soft">
                  Retour signalé : confirmez la réception physique par le marchand.
                </p>
                <Button
                  size="sm"
                  variant="forest"
                  disabled={pending}
                  onClick={() => exec(() => confirmMerchantReturnReceived(incident.deliveryId), "Retour confirmé et journalisé.")}
                  className="gap-1.5"
                >
                  {pending ? <Loader2 className="size-4 animate-spin" /> : <Undo2 className="size-4" />}
                  Confirmer la réception
                </Button>
              </div>
            ) : (
              <div className="grid gap-3 rounded-2xl border border-border bg-surface p-4">
                <p className="text-caption font-semibold text-ink-soft">
                  Clore ce litige après échange avec les parties. Issue et motif sont journalisés.
                </p>
                <div className="grid gap-2 sm:grid-cols-[minmax(0,14rem)_1fr]">
                  <Select
                    aria-label="Issue du litige"
                    size="sm"
                    value={kind}
                    disabled={pending}
                    onChange={(event) => setKind(event.target.value as IncidentResolution["kind"])}
                  >
                    {RESOLUTION_CHOICES.map((choice) => (
                      <option key={choice} value={choice}>
                        {RESOLUTION_KIND_LABELS[choice]}
                      </option>
                    ))}
                  </Select>
                  <Input
                    aria-label="Motif de résolution"
                    size="sm"
                    placeholder="Motif (obligatoire) : ce qui a été décidé et pourquoi"
                    value={reason}
                    disabled={pending}
                    maxLength={500}
                    onChange={(event) => setReason(event.target.value)}
                  />
                </div>
                <div>
                  <Button size="sm" variant="forest" disabled={pending} onClick={onResolve} className="gap-1.5">
                    {pending ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
                    Clore le litige
                  </Button>
                </div>
              </div>
            )
          ) : null}

          {/* Chronologie + notes internes */}
          <div className="grid gap-3">
            <p className="text-xs font-semibold uppercase tracking-wider text-ink-soft">Historique du dossier</p>
            <ol className="grid gap-0">
              {timeline.map((row, index) => (
                <li key={row.key} className="relative flex gap-3 pb-3 last:pb-0">
                  {index < timeline.length - 1 ? (
                    <span aria-hidden className="absolute left-[5px] top-3 h-full w-px bg-border" />
                  ) : null}
                  <span
                    aria-hidden
                    className={cn(
                      "relative mt-1.5 size-[11px] shrink-0 rounded-full border-2 border-surface",
                      row.tone === "end" ? "bg-leaf" : row.tone === "note" ? "bg-forest" : row.tone === "start" ? "bg-destructive" : "bg-sand-strong"
                    )}
                  />
                  <div className="min-w-0">
                    <p className={cn("text-sm text-ink", row.tone === "note" && "italic")}>{row.label}</p>
                    <p className="text-caption text-ink-soft">
                      {row.by ? `${row.by} · ` : ""}
                      {formatDate(row.at)} {formatTime(row.at)}
                    </p>
                  </div>
                </li>
              ))}
            </ol>

            <div className="flex items-center gap-2">
              <Input
                aria-label="Note interne"
                size="sm"
                placeholder="Ajouter une note interne (visible du Support uniquement)"
                value={note}
                disabled={pending}
                maxLength={500}
                onChange={(event) => setNote(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    onNote();
                  }
                }}
              />
              <Button size="icon-sm" variant="outline" disabled={pending} onClick={onNote} aria-label="Enregistrer la note">
                <Send className="size-4" />
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </Card>
  );
}
