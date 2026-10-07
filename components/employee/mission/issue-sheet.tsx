"use client";

/**
 * components/employee/mission/issue-sheet.tsx
 * « Signaler un problème » : fiche de déclaration d'incident TYPÉE (FR-15).
 * Un signalement abouti crée un état d'incident VISIBLE (pastille sur la carte
 * mission + ligne en base) — jamais d'échec silencieux : toute erreur est
 * affichée dans la fiche avec possibilité de réessayer.
 *
 * Certains motifs (client injoignable/absent, marchand indisponible, commande
 * incorrecte) déclenchent un RETOUR de la commande au marchand (W-06, BR-12) :
 * la fiche l'annonce explicitement avant l'envoi.
 */
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2, TriangleAlert, Undo2 } from "lucide-react";
import Sheet from "@/components/employee/sheet";
import { Badge, Button } from "@/components/ui";
import { reportIssue } from "@/lib/sugu/employee/actions";
import {
  INCIDENT_TYPE_LABELS,
  REPORTABLE_INCIDENT_TYPES,
  RETURNABLE_INCIDENT_TYPES,
  type IncidentType,
} from "@/lib/sugu/employee/types";

export default function IssueSheet({
  deliveryId,
  hasIncident,
}: {
  deliveryId: string;
  hasIncident: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<IncidentType>("client_injoignable");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [reported, setReported] = useState(hasIncident);
  const [pending, startTransition] = useTransition();

  const returnsToMerchant = RETURNABLE_INCIDENT_TYPES.has(type);

  function submit() {
    setError(null);
    startTransition(async () => {
      const result = await reportIssue(deliveryId, type, note);
      if (!result.ok) {
        setError(result.error === "forbidden" ? "Session expirée — reconnectez-vous." : result.error);
        return;
      }
      setReported(true);
      setOpen(false);
      setNote("");
      router.refresh();
    });
  }

  if (reported) {
    return (
      <Badge variant="destructive" className="gap-1.5">
        <TriangleAlert className="size-3.5" />
        Incident signalé
      </Badge>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex min-h-10 items-center justify-center gap-1.5 rounded-full px-3 text-caption font-semibold text-destructive transition-all hover:bg-destructive/10 active:scale-95"
      >
        <TriangleAlert className="size-3.5" />
        Signaler un problème
      </button>

      <Sheet open={open} onClose={() => setOpen(false)} title="Signaler un problème">
        <div className="grid gap-3">
          <fieldset className="grid gap-2">
            <legend className="text-caption font-semibold uppercase tracking-wider text-ink-soft">
              Motif
            </legend>
            <div className="grid gap-2">
              {REPORTABLE_INCIDENT_TYPES.map((option) => {
                const selected = option === type;
                return (
                  <label
                    key={option}
                    className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border px-3.5 text-sm font-medium transition-colors ${
                      selected
                        ? "border-destructive bg-destructive/10 text-destructive"
                        : "border-border bg-surface text-ink hover:bg-mist/60"
                    }`}
                  >
                    <input
                      type="radio"
                      name="incident-type"
                      value={option}
                      checked={selected}
                      onChange={() => setType(option)}
                      className="size-4 accent-[var(--destructive)]"
                    />
                    {INCIDENT_TYPE_LABELS[option]}
                  </label>
                );
              })}
            </div>
          </fieldset>

          {returnsToMerchant ? (
            <p className="flex items-start gap-2 rounded-xl bg-destructive/10 px-3.5 py-3 text-caption font-semibold text-destructive">
              <Undo2 className="mt-0.5 size-4 shrink-0" />
              Ce motif retourne la commande au marchand et clôture la mission. Le paiement du
              marchand restera détenu.
            </p>
          ) : null}

          <label htmlFor="issue-note" className="text-caption font-semibold uppercase tracking-wider text-ink-soft">
            Décrivez la situation
          </label>
          <textarea
            id="issue-note"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            rows={4}
            maxLength={500}
            placeholder="Ex. : client injoignable après trois appels, portail fermé…"
            className="w-full resize-none rounded-xl border border-input bg-surface px-4 py-3 text-body text-ink outline-none transition-[border-color,box-shadow] placeholder:text-ink-soft/60 focus-visible:border-primary focus-visible:ring-[3px] focus-visible:ring-primary/20"
          />
          {error ? (
            <p role="alert" className="flex items-center gap-1.5 text-caption font-semibold text-destructive">
              <TriangleAlert className="size-3.5 shrink-0" />
              {error}
            </p>
          ) : null}
          <Button type="button" variant="destructive" size="lg" onClick={submit} disabled={pending || !note.trim()}>
            {pending ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
            {pending ? "Envoi…" : "Envoyer le signalement"}
          </Button>
          <p className="text-center text-caption text-ink-soft">
            Votre société et le support Sugu sont informés immédiatement.
          </p>
        </div>
      </Sheet>
    </>
  );
}
