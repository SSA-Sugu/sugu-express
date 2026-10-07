"use client";

/**
 * components/employee/mission/otp-sheet.tsx
 * Étape finale de la mission : saisie du code OTP communiqué par le client
 * (W-05, FR-11/12, BR-09). La livraison ne peut PAS être clôturée sans code
 * valide — sinon elle est escaladée au Support et le paiement reste détenu
 * (BR-13). La valeur du code n'est jamais persistée dans app_sugu.
 */
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { KeyRound, Loader2, Lock, ShieldCheck, TriangleAlert } from "lucide-react";
import Sheet from "@/components/employee/sheet";
import { Button } from "@/components/ui";
import { submitDeliveryOtp } from "@/lib/sugu/employee/actions";
import { OTP_CTA } from "@/lib/sugu/employee/types";

/** Durée de verrouillage restante (« 12 min »), jamais négative. */
function minutesLeft(lockedUntil: string | null): number {
  if (!lockedUntil) return 0;
  return Math.max(0, Math.ceil((new Date(lockedUntil).getTime() - Date.now()) / 60_000));
}

export default function OtpSheet({
  deliveryId,
  attempts,
  lockedUntil,
}: {
  deliveryId: string;
  attempts: number;
  lockedUntil: string | null;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [locked, setLocked] = useState(() => minutesLeft(lockedUntil));

  // Le verrou anti-abus se rafraîchit chaque minute (BR-13).
  useEffect(() => {
    if (!lockedUntil) return;
    const tick = () => setLocked(minutesLeft(lockedUntil));
    tick();
    const interval = setInterval(tick, 30_000);
    return () => clearInterval(interval);
  }, [lockedUntil]);

  const remainingAttempts = Math.max(0, 3 - attempts);

  function submit() {
    setError(null);
    const value = code.replace(/\D/g, "");
    if (value.length < 4) {
      setError("Saisissez le code à 6 chiffres communiqué par le client.");
      return;
    }
    startTransition(async () => {
      const result = await submitDeliveryOtp(deliveryId, value);
      if (!result.ok) {
        setError(result.error === "forbidden" ? "Session expirée — reconnectez-vous." : result.error);
        return;
      }
      setCode("");
      setOpen(false);
      router.refresh();
    });
  }

  if (locked > 0) {
    return (
      <div
        role="status"
        className="flex min-h-12 items-center justify-center gap-2 rounded-full bg-destructive/10 px-5 text-sm font-semibold text-destructive"
      >
        <Lock className="size-4" />
        Saisie bloquée — réessayez dans {locked} min
      </div>
    );
  }

  return (
    <>
      <Button type="button" variant="forest" size="lg" onClick={() => setOpen(true)} className="w-full">
        <KeyRound className="size-4" />
        {OTP_CTA.label}
      </Button>

      <Sheet open={open} onClose={() => setOpen(false)} title="Confirmer la livraison">
        <div className="grid gap-3">
          <p className="text-sm text-ink-soft">{OTP_CTA.hint}</p>

          <label htmlFor="otp-code" className="text-caption font-semibold uppercase tracking-wider text-ink-soft">
            Code client
          </label>
          <input
            id="otp-code"
            value={code}
            onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="••••••"
            aria-label="Code de confirmation du client"
            className="w-full rounded-xl border border-input bg-surface px-4 py-3 text-center text-2xl font-bold tracking-[0.4em] text-ink outline-none transition-[border-color,box-shadow] placeholder:text-ink-soft/40 focus-visible:border-primary focus-visible:ring-[3px] focus-visible:ring-primary/20"
          />

          {attempts > 0 ? (
            <p className="flex items-center gap-1.5 text-caption font-medium text-ink-soft">
              <ShieldCheck className="size-3.5 shrink-0 text-primary" />
              Tentatives restantes avant escalade Support : {remainingAttempts}
            </p>
          ) : null}

          {error ? (
            <p role="alert" className="flex items-center gap-1.5 text-caption font-semibold text-destructive">
              <TriangleAlert className="size-3.5 shrink-0" />
              {error}
            </p>
          ) : null}

          <Button
            type="button"
            variant="forest"
            size="lg"
            onClick={submit}
            disabled={pending || code.length < 4}
          >
            {pending ? <Loader2 className="size-4 animate-spin" /> : <ShieldCheck className="size-4" />}
            {pending ? "Vérification…" : "Valider la livraison"}
          </Button>
          <p className="text-center text-caption text-ink-soft">
            Le paiement du marchand n&apos;est libéré qu&apos;après un code valide.
          </p>
        </div>
      </Sheet>
    </>
  );
}
