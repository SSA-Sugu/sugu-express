"use client";

/**
 * components/employee/mission/checkpoint-button.tsx
 * CTA principal de la carte mission : fait avancer la mission d'un point
 * d'étape (« Démarrer vers le restaurant » → … → « Confirmer la livraison »).
 *
 * Comportement (spécification) :
 *  · En ligne : Server Action advanceMission, état de chargement, erreur
 *    visible + « Réessayer ». L'ordre des jalons est imposé côté serveur.
 *  · Hors-ligne : l'action est mise en file (lib/pwa/outbox.ts) et le bouton
 *    affiche honnêtement « En attente de synchronisation » — jamais un faux
 *    accusé de confirmation. La file est rejouée au retour du réseau.
 */
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Check, CloudOff, Loader2, ShieldAlert, TriangleAlert, Undo2 } from "lucide-react";
import { advanceMission } from "@/lib/sugu/employee/actions";
import { CHECKPOINT_CTA, type MissionStep } from "@/lib/sugu/employee/types";
import { enqueueOutbox, isQueued, subscribeOutbox } from "@/lib/pwa/outbox";
import { Button } from "@/components/ui";
import OtpSheet from "./otp-sheet";

export default function CheckpointButton({
  deliveryId,
  step,
  otpAttempts = 0,
  otpLockedUntil = null,
}: {
  deliveryId: string;
  step: MissionStep;
  otpAttempts?: number;
  otpLockedUntil?: string | null;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [queued, setQueued] = useState(false);

  useEffect(() => {
    const refresh = () => {
      if (
        step === "delivered" ||
        step === "to_client" ||
        step === "blocked" ||
        step === "returned" ||
        step === "cancelled"
      ) {
        setQueued(false);
        return;
      }
      setQueued(isQueued(deliveryId, CHECKPOINT_CTA[step].checkpoint));
    };
    refresh();
    return subscribeOutbox(refresh);
  }, [deliveryId, step]);

  if (step === "delivered") return null;
  /* Mission annulée avec la commande Biolink : plus rien à faire. */
  if (step === "cancelled") return null;

  /* Étape finale : la clôture passe par le code OTP du client (BR-09). */
  if (step === "to_client") {
    return <OtpSheet deliveryId={deliveryId} attempts={otpAttempts} lockedUntil={otpLockedUntil} />;
  }

  /* Mission escaladée au Support : aucune action coursier possible (BR-13). */
  if (step === "blocked") {
    return (
      <div
        role="status"
        className="flex min-h-12 items-center justify-center gap-2 rounded-full bg-destructive/10 px-5 text-center text-sm font-semibold text-destructive"
      >
        <ShieldAlert className="size-4 shrink-0" />
        En attente de la décision du support Sugu
      </div>
    );
  }

  /* Retour marchand : la commande est repartie, la mission est close (BR-12). */
  if (step === "returned") {
    return (
      <div
        role="status"
        className="flex min-h-12 items-center justify-center gap-2 rounded-full bg-sand px-5 text-center text-sm font-semibold text-ink-soft"
      >
        <Undo2 className="size-4 shrink-0" />
        Commande retournée au marchand
      </div>
    );
  }

  const { checkpoint, label } = CHECKPOINT_CTA[step];

  function confirm() {
    setError(null);
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      enqueueOutbox({ action: "advanceMission", deliveryId, checkpoint });
      return;
    }
    startTransition(async () => {
      const result = await advanceMission(deliveryId, checkpoint);
      if (!result.ok) {
        setError(result.error === "forbidden" ? "Session expirée — reconnectez-vous." : result.error);
        return;
      }
      setDone(true);
      router.refresh();
    });
  }

  if (queued) {
    return (
      <div
        role="status"
        className="flex min-h-12 items-center justify-center gap-2 rounded-full bg-sand px-5 text-sm font-semibold text-ink-soft"
      >
        <CloudOff className="size-4" />
        En attente de synchronisation
      </div>
    );
  }

  return (
    <div>
      <Button
        type="button"
        variant="forest"
        size="lg"
        onClick={confirm}
        disabled={pending || done}
        className="w-full"
      >
        {pending ? (
          <Loader2 className="size-4 animate-spin" />
        ) : done ? (
          <Check className="size-4" />
        ) : (
          <ArrowRight className="size-4" />
        )}
        {pending ? "Confirmation…" : done ? "Étape confirmée" : label}
      </Button>
      {error ? (
        <p role="alert" className="mt-2 flex items-center justify-center gap-1.5 text-center text-caption font-semibold text-destructive">
          <TriangleAlert className="size-3.5 shrink-0" />
          {error} — touchez pour réessayer.
        </p>
      ) : null}
    </div>
  );
}
