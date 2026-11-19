"use client";

/**
 * components/employee/mission/cod-payment-link-button.tsx
 * Lien de paiement des produits d'une commande « paiement à la livraison »
 * (COD), remis au coursier avec sa mission dès qu'elle lui est attribuée.
 *
 * Deux gestes : COPIER le lien (le coursier le colle dans l'app de son choix —
 * aucune intégration d'envoi n'est nécessaire) et OUVRIR le lien pour régler
 * lui-même le marchand quand il a encaissé les espèces des produits.
 */
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Banknote, Check, Copy, ExternalLink, Link2, Loader2, RefreshCw, TriangleAlert, Wallet } from "lucide-react";
import { Button } from "@/components/ui";
import { getCodPaymentLink } from "@/lib/sugu/employee/actions";

type Stage = "on_route" | "delivered";

const COPY: Record<Stage, { title: string; hint: string }> = {
  on_route: {
    title: "Lien de paiement des produits",
    hint: "Copiez-le et envoyez-le au client. S'il règle en espèces, payez le marchand vous-même avec ce même lien.",
  },
  delivered: {
    title: "Réglez le marchand",
    hint: "Produits encaissés en espèces ? Ouvrez ce lien pour payer le marchand vous-même — vous gardez les espèces.",
  },
};

export default function CodPaymentLinkButton({
  deliveryId,
  initialUrl = null,
  stage = "on_route",
}: {
  deliveryId: string;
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

  const copy = COPY[stage];

  return (
    <section className="min-w-0 overflow-hidden rounded-2xl border border-amber-200 bg-linear-to-br from-amber-50 via-white to-white">
      <div className="flex items-start gap-3 border-b border-amber-100 px-4 py-3.5">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-800">
          <Wallet className="size-4" strokeWidth={2} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-amber-950">{copy.title}</p>
          <p className="mt-0.5 text-[11px] leading-relaxed text-amber-900/80">{copy.hint}</p>
        </div>
      </div>

      <div className="grid min-w-0 grid-cols-1 gap-2.5 p-4">
        {url ? (
          <>
            <div className="flex min-w-0 items-center gap-2 rounded-xl border border-amber-200 bg-white px-3 py-2">
              <Link2 className="size-4 shrink-0 text-amber-700" />
              <code className="min-w-0 flex-1 truncate text-xs text-ink">{url}</code>
            </div>

            <Button
              type="button"
              variant="forest"
              size="default"
              onClick={copyLink}
              className="w-full justify-center gap-2"
            >
              {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
              {copied ? "Lien copié" : "Copier le lien"}
            </Button>

            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-full border border-amber-300 bg-white px-5 text-sm font-semibold text-amber-950 transition-all duration-200 hover:bg-amber-50 active:scale-[0.97]"
            >
              <ExternalLink className="size-4" />
              Ouvrir le lien
            </a>

          </>
        ) : (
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
        )}

        <p className="flex items-center gap-1.5 text-[11px] text-amber-900/80">
          <Banknote className="size-3.5 shrink-0" />
          Frais de livraison à encaisser en espèces.
        </p>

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
    </section>
  );
}
