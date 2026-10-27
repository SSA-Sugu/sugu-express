"use client";

/**
 * components/employee/mission/merchant-remittance-button.tsx
 * Bouton interactif permettant au coursier d'enregistrer la remise des espèces
 * produits au marchand pour une commande en paiement à la livraison (COD).
 */
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Banknote, Check, Loader2, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui";
import { remitMerchantCash } from "@/lib/sugu/employee/actions";

export default function MerchantRemittanceButton({
  deliveryId,
  merchantName,
}: {
  deliveryId: string;
  merchantName: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function handleRemit() {
    setError(null);
    startTransition(async () => {
      const result = await remitMerchantCash(deliveryId);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      router.refresh();
    });
  }

  return (
    <div className="grid gap-2">
      <Button
        type="button"
        variant="forest"
        size="default"
        onClick={handleRemit}
        disabled={pending}
        className="w-full justify-center shadow-sm"
      >
        {pending ? (
          <Loader2 className="size-4 animate-spin" />
        ) : (
          <Banknote className="size-4" />
        )}
        {pending ? "Enregistrement…" : `Confirmer le versement à ${merchantName}`}
      </Button>

      {error ? (
        <p role="alert" className="flex items-center gap-1.5 text-caption font-semibold text-destructive">
          <TriangleAlert className="size-3.5 shrink-0" />
          {error}
        </p>
      ) : null}
    </div>
  );
}
