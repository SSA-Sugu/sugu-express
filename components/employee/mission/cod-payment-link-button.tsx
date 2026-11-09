"use client";

/**
 * components/employee/mission/cod-payment-link-button.tsx
 * Lien de paiement des produits d'une commande « paiement à la livraison »
 * (COD), remis au coursier avec sa mission dès qu'il a la commande en main.
 *
 * À la remise, deux possibilités avec le MÊME lien :
 *   · le client règle les produits (WhatsApp / SMS / copie) ;
 *   · le client donne les espèces et le coursier règle LUI-MÊME le marchand
 *     avec le lien (au lieu de lui remettre les espèces).
 * Les frais de livraison restent en espèces ; la clôture passe toujours par le
 * code du client (OTP). Règles d'affichage : `lib/sugu/employee/cod-link.ts`.
 */
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Copy,
  ExternalLink,
  Link2,
  Loader2,
  MessageCircle,
  MessageSquare,
  RefreshCw,
  TriangleAlert,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui";
import { getCodPaymentLink } from "@/lib/sugu/employee/actions";

type Stage = "on_route" | "delivered";

const COPY: Record<Stage, { title: string; body: string }> = {
  on_route: {
    title: "Lien de paiement des produits",
    body: "À la remise, deux possibilités : le client règle les produits avec ce lien, ou il vous remet les espèces et vous réglez ensuite le marchand vous-même avec ce même lien. Les frais de livraison restent à encaisser en espèces. Dans tous les cas, la livraison se clôture avec le code du client.",
  },
  delivered: {
    title: "Reste à régler le marchand",
    body: "Livraison confirmée. Le client peut régler les produits avec ce lien ; si vous avez encaissé les espèces des produits, payez le marchand vous-même avec ce lien au lieu de lui remettre les espèces — vous gardez alors les espèces encaissées. Les frais de livraison restent à vous.",
  },
};

export default function CodPaymentLinkButton({
  deliveryId,
  orderRef,
  recipientName,
  recipientPhone,
  initialUrl = null,
  stage = "on_route",
}: {
  deliveryId: string;
  orderRef: string;
  recipientName: string;
  recipientPhone: string | null;
  /** Lien déjà remis avec la mission (construit côté serveur). */
  initialUrl?: string | null;
  stage?: Stage;
}) {
  const router = useRouter();
  const [url, setUrl] = useState<string | null>(initialUrl);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, startTransition] = useTransition();

  // Repli : le lien n'a pas pu être construit avec la mission (configuration
  // Biolink absente) — le coursier peut le redemander.
  function createLink() {
    setError(null);
    startTransition(async () => {
      const result = await getCodPaymentLink(deliveryId);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setUrl(result.url);
      router.refresh();
    });
  }

  async function copyLink() {
    if (!url) return;
    try {
      if (!navigator.clipboard) throw new Error("clipboard_unavailable");
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError("Copie impossible — sélectionnez le lien manuellement.");
    }
  }

  const phoneDigits = recipientPhone?.replace(/\D/g, "") ?? "";
  const phoneDial = recipientPhone?.replace(/[^\d+]/g, "") ?? "";
  const message = `Bonjour ${recipientName}, voici le lien pour régler les produits de votre commande ${orderRef} : ${url}. Les frais de livraison restent à régler en espèces au livreur.`;
  const whatsappUrl =
    url && phoneDigits ? `https://wa.me/${phoneDigits}?text=${encodeURIComponent(message)}` : null;
  const smsUrl = url && phoneDial ? `sms:${phoneDial}?body=${encodeURIComponent(message)}` : null;
  const copy = COPY[stage];

  return (
    <div className="grid gap-3 rounded-2xl border border-amber-200 bg-amber-50/70 p-4">
      <div className="grid gap-1">
        <p className="text-sm font-bold text-amber-950">{copy.title}</p>
        <p className="text-caption leading-relaxed text-amber-900">{copy.body}</p>
        <p className="text-caption font-semibold leading-relaxed text-amber-950">
          N&apos;envoyez pas le lien au client s&apos;il a déjà payé les produits en espèces.
        </p>
      </div>

      {!url ? (
        <Button
          type="button"
          variant="secondary"
          size="default"
          onClick={createLink}
          disabled={pending}
          className="w-full justify-center"
        >
          {pending ? <Loader2 className="size-4 animate-spin" /> : <Link2 className="size-4" />}
          {pending ? "Préparation du lien…" : "Obtenir le lien de paiement"}
        </Button>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2">
          {stage === "delivered" ? (
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-h-11 items-center justify-center gap-2 rounded-full bg-forest px-4 text-sm font-semibold text-white transition-colors hover:bg-forest-deep sm:col-span-2"
            >
              <Wallet className="size-4" />
              Payer le marchand avec ce lien
            </a>
          ) : null}
          {whatsappUrl ? (
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-h-11 items-center justify-center gap-2 rounded-full border border-amber-300 bg-white px-4 text-sm font-semibold text-amber-950 transition-colors hover:bg-amber-100"
            >
              <MessageCircle className="size-4" />
              Envoyer au client (WhatsApp)
            </a>
          ) : null}
          {smsUrl ? (
            <a
              href={smsUrl}
              className="flex min-h-11 items-center justify-center gap-2 rounded-full border border-amber-300 bg-white px-4 text-sm font-semibold text-amber-950 transition-colors hover:bg-amber-100"
            >
              <MessageSquare className="size-4" />
              Envoyer au client (SMS)
            </a>
          ) : null}
          {stage === "on_route" ? (
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-h-11 items-center justify-center gap-2 rounded-full border border-amber-300 bg-white px-4 text-sm font-semibold text-amber-950 transition-colors hover:bg-amber-100"
            >
              <ExternalLink className="size-4" />
              Ouvrir le lien
            </a>
          ) : null}
          <Button
            type="button"
            variant="secondary"
            size="default"
            onClick={copyLink}
            className="justify-center"
          >
            <Copy className="size-4" />
            {copied ? "Lien copié" : "Copier le lien"}
          </Button>
        </div>
      )}

      {error ? (
        <div className="grid gap-2">
          <p role="alert" className="flex items-center gap-1.5 text-caption font-semibold text-destructive">
            <TriangleAlert className="size-3.5 shrink-0" />
            {error}
          </p>
          {!url ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={createLink}
              disabled={pending}
              className="justify-center"
            >
              <RefreshCw className="size-3.5" />
              Réessayer
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
