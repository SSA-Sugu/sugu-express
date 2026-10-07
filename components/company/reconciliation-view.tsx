"use client";

/**
 * components/company/reconciliation-view.tsx
 * Rapprochement des espèces par coursier (W-07, FR-14, BR-14).
 * Le gestionnaire saisit le montant réellement reçu : tout écart exige un
 * MOTIF obligatoire (contrôle anti-fraude du PRD). La saisie par défaut est le
 * montant attendu — l'action serveur re-vérifie tout et borne l'écriture à la
 * société du gestionnaire.
 */
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Banknote, Check, Loader2 } from "lucide-react";
import { Badge, Button, Card, Input } from "@/components/ui";
import { recordReconciliation } from "@/lib/sugu/manager/actions";
import { formatXof } from "@/lib/sugu/format";
import type { ReconciliationRow } from "@/lib/sugu/manager/types";

/** Champs de saisie d'une ligne de rapprochement (montant + motif d'écart). */
function ReconciliationControls({
  row,
  raw,
  reason,
  mismatch,
  received,
  closed,
  isBusy,
  onAmount,
  onReason,
  onSubmit,
}: {
  row: ReconciliationRow;
  raw: string;
  reason: string;
  mismatch: boolean;
  received: number;
  closed: boolean;
  isBusy: boolean;
  onAmount: (value: string) => void;
  onReason: (value: string) => void;
  onSubmit: () => void;
}) {
  return (
    <>
      <div className="flex flex-wrap items-end gap-4">
        <div className="flex flex-col gap-1">
          <span className="text-caption font-semibold uppercase tracking-wider text-ink-soft">
            Montant attendu
          </span>
          <span className="text-body font-bold tabular-nums text-ink">
            {formatXof(row.expectedAmount)}
          </span>
        </div>
        <div className="flex min-w-[10rem] flex-1 flex-col gap-1">
          <label
            htmlFor={`received-${row.id}`}
            className="text-caption font-semibold uppercase tracking-wider text-ink-soft"
          >
            Montant reçu (FCFA)
          </label>
          <Input
            id={`received-${row.id}`}
            inputMode="numeric"
            value={raw}
            disabled={closed || isBusy}
            onChange={(event) => onAmount(event.target.value.replace(/[^\d]/g, ""))}
            className="tabular-nums"
          />
        </div>
      </div>

      {mismatch ? (
        <div className="flex flex-col gap-1.5">
          <p className="flex items-center gap-1.5 text-caption font-semibold text-destructive">
            <AlertCircle className="size-3.5 shrink-0" />
            Écart de {formatXof(Math.abs(received - row.expectedAmount))} — motif obligatoire.
          </p>
          <Input
            aria-label="Motif de l'écart"
            placeholder="Ex. : client a payé en partie, monnaie manquante…"
            value={reason}
            disabled={closed || isBusy}
            maxLength={500}
            onChange={(event) => onReason(event.target.value)}
          />
        </div>
      ) : null}

      {row.discrepancyReason ? (
        <p className="text-caption text-ink-soft">
          Motif consigné : <span className="font-medium text-ink">{row.discrepancyReason}</span>
        </p>
      ) : null}

      <div className="flex justify-end">
        <Button
          size="sm"
          variant={mismatch ? "destructive" : "forest"}
          disabled={closed || isBusy}
          onClick={onSubmit}
          className="gap-1.5"
        >
          {isBusy ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
          {closed ? "Déjà rapproché" : isBusy ? "Enregistrement…" : "Enregistrer"}
        </Button>
      </div>
    </>
  );
}

function parseAmount(raw: string): number {
  return Number(raw.replace(/[^\d]/g, ""));
}

export default function ReconciliationView({ rows }: { rows: ReconciliationRow[] }) {
  const router = useRouter();
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; type: "success" | "error" } | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(row: ReconciliationRow) {
    const received = parseAmount(amounts[row.id] ?? String(row.expectedAmount));
    const reason = (reasons[row.id] ?? "").trim();
    setMessage(null);

    if (!Number.isFinite(received) || received < 0) {
      setMessage({ text: "Montant reçu invalide.", type: "error" });
      return;
    }
    if (received !== row.expectedAmount && !reason) {
      setMessage({
        text: "Un motif est requis lorsque le montant reçu diffère du montant attendu.",
        type: "error",
      });
      return;
    }

    setBusyId(row.id);
    startTransition(async () => {
      const result = await recordReconciliation({
        reconciliationId: row.id,
        receivedAmount: received,
        discrepancyReason: reason,
      });
      setBusyId(null);
      if (!result.ok) {
        setMessage({
          text: result.error === "forbidden" ? "Session expirée — reconnectez-vous." : result.error,
          type: "error",
        });
        return;
      }
      setMessage({ text: "Rapprochement enregistré.", type: "success" });
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-3.5">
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
        {rows.map((row) => {
          const isBusy = busyId === row.id || pending;
          const raw = amounts[row.id] ?? String(row.expectedAmount);
          const received = parseAmount(raw);
          const mismatch = Number.isFinite(received) && received !== row.expectedAmount;
          const closed = row.status === "reconciled";

          return (
            <li key={row.id}>
              <Card className="grid gap-4 p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-sand text-primary">
                      <Banknote className="size-5" strokeWidth={1.9} />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-ink">{row.employeeName}</p>
                      <p className="truncate text-caption text-ink-soft">
                        {row.orderRef ? `Course ${row.orderRef}` : "Rapprochement de compte"}
                      </p>
                    </div>
                  </div>
                  <Badge
                    variant={
                      row.status === "reconciled"
                        ? "success"
                        : row.status === "discrepancy"
                          ? "destructive"
                          : "warning"
                    }
                  >
                    {row.status === "reconciled"
                      ? "Rapproché"
                      : row.status === "discrepancy"
                        ? "Écart signalé"
                        : "À rapprocher"}
                  </Badge>
                </div>
                <ReconciliationControls
                  row={row}
                  raw={raw}
                  reason={reasons[row.id] ?? ""}
                  mismatch={mismatch}
                  received={received}
                  closed={closed}
                  isBusy={isBusy}
                  onAmount={(value) => setAmounts((prev) => ({ ...prev, [row.id]: value }))}
                  onReason={(value) => setReasons((prev) => ({ ...prev, [row.id]: value }))}
                  onSubmit={() => submit(row)}
                />
              </Card>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
