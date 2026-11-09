"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Copy,
  ExternalLink,
  Link2,
  Loader2,
  MessageCircle,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui";
import { getCodPaymentLink } from "@/lib/sugu/employee/actions";

export default function CodPaymentLinkButton({
  deliveryId,
  orderRef,
  recipientName,
  recipientPhone,
}: {
  deliveryId: string;
  orderRef: string;
  recipientName: string;
  recipientPhone: string | null;
}) {
  const router = useRouter();
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, startTransition] = useTransition();

  function createLink() {
    setError(null);
    startTransition(async () => {
      const result = await getCodPaymentLink(deliveryId);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setUrl(result.url);
    });
  }

  async function copyLink() {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setError("Impossible de copier le lien depuis cet appareil.");
    }
  }

  const phone = recipientPhone?.replace(/\D/g, "") ?? "";
  const message = `Bonjour ${recipientName}, voici le lien pour régler les produits de votre commande ${orderRef} : ${url}. Les frais de livraison restent à régler en espèces au livreur.`;
  const whatsappUrl =
    url && phone
      ? `https://wa.me/${phone}?text=${encodeURIComponent(message)}`
      : null;

  return (
    <div className="grid gap-2 rounded-2xl border border-amber-200 bg-amber-50/70 p-4">
      <p className="text-sm font-bold text-amber-950">Paiement mobile des produits</p>
      <p className="text-caption leading-relaxed text-amber-900">
        Envoyez ce lien au client ou ouvrez-le sur votre téléphone pour payer. Si vous avez déjà
        encaissé les espèces des produits, conservez-les comme remboursement ; les frais de
        livraison restent séparés. Après confirmation, le même lien affiche le suivi de la commande.
      </p>
      {!url ? (
        <Button
          type="button"
          variant="forest"
          size="default"
          onClick={createLink}
          disabled={pending}
          className="w-full justify-center"
        >
          {pending ? <Loader2 className="size-4 animate-spin" /> : <Link2 className="size-4" />}
          {pending ? "Préparation du lien…" : "Générer le lien de paiement"}
        </Button>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2">
          {whatsappUrl ? (
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-h-11 items-center justify-center gap-2 rounded-full bg-forest px-4 text-sm font-semibold text-white transition-colors hover:bg-forest-deep"
            >
              <MessageCircle className="size-4" />
              Envoyer par WhatsApp
            </a>
          ) : null}
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-11 items-center justify-center gap-2 rounded-full border border-amber-300 bg-white px-4 text-sm font-semibold text-amber-950 transition-colors hover:bg-amber-100"
          >
            <ExternalLink className="size-4" />
            Payer sur ce téléphone
          </a>
          <Button
            type="button"
            variant="secondary"
            size="default"
            onClick={copyLink}
            className="justify-center sm:col-span-2"
          >
            <Copy className="size-4" />
            {copied ? "Lien copié" : "Copier le lien"}
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="default"
            onClick={() => router.refresh()}
            className="justify-center sm:col-span-2"
          >
            <RefreshCw className="size-4" />
            Actualiser le statut du paiement
          </Button>
        </div>
      )}
      {error ? (
        <p role="alert" className="text-caption font-semibold text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
