"use client";

/**
 * components/employee/help-sheet.tsx
 * « Aide & support » de l'espace livreur : fiche rappelant que la société de
 * livraison est le premier contact du coursier, avec les coordonnées du
 * support plateforme quand elles sont configurées.
 *
 * Coordonnées via variables d'environnement publiques :
 *   NEXT_PUBLIC_SUGU_SUPPORT_PHONE / NEXT_PUBLIC_SUGU_SUPPORT_EMAIL
 * En leur absence, AUCUN faux numéro n'est affiché : la fiche renvoie
 * honnêtement vers la société de livraison.
 */
import { useState } from "react";
import { CircleHelp, Mail, MessageCircle, Phone } from "lucide-react";
import Sheet from "@/components/employee/sheet";
import { contactSupportMessage, whatsappLink } from "@/lib/sugu/support/whatsapp";

const SUPPORT_PHONE = process.env.NEXT_PUBLIC_SUGU_SUPPORT_PHONE ?? "";
const SUPPORT_EMAIL = process.env.NEXT_PUBLIC_SUGU_SUPPORT_EMAIL ?? "";

export default function HelpSheet({
  companyName,
  supportWhatsapp = null,
}: {
  companyName: string;
  /** Numéro WhatsApp Business du support (configuré par le dev principal). */
  supportWhatsapp?: string | null;
}) {
  const [open, setOpen] = useState(false);
  const whatsappHref = whatsappLink(
    supportWhatsapp,
    contactSupportMessage(companyName ? `coursier de ${companyName}.` : undefined)
  );

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="flex min-h-12 w-full items-center gap-3 rounded-2xl border border-border bg-surface px-4 text-left shadow-card transition-all hover:shadow-lift active:scale-[0.99]"
      >
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-sand text-primary">
          <CircleHelp className="size-4" />
        </span>
        <span className="flex-1 text-sm font-semibold text-ink">Aide &amp; support</span>
      </button>

      <Sheet open={open} onClose={() => setOpen(false)} title="Aide & support">
        <div className="grid gap-3">
          <p className="text-sm leading-6 text-ink-soft">
            Un problème pendant une mission ? Votre société de livraison
            {companyName ? ` (${companyName})` : ""} reste votre premier contact : elle suit
            vos courses en temps réel et peut réassigner une mission si nécessaire.
          </p>
          {whatsappHref ? (
            <a
              href={whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-h-12 items-center gap-3 rounded-2xl border border-border bg-surface px-4 text-sm font-semibold text-ink transition-all hover:bg-sand active:scale-[0.99]"
            >
              <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-leaf-soft text-leaf-deep">
                <MessageCircle className="size-4" />
              </span>
              Écrire au support sur WhatsApp
            </a>
          ) : null}
          {SUPPORT_PHONE ? (
            <a
              href={`tel:${SUPPORT_PHONE.replace(/\s+/g, "")}`}
              className="flex min-h-12 items-center gap-3 rounded-2xl border border-border bg-surface px-4 text-sm font-semibold text-ink transition-all hover:bg-sand active:scale-[0.99]"
            >
              <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-sand text-primary">
                <Phone className="size-4" />
              </span>
              {SUPPORT_PHONE}
            </a>
          ) : null}
          {SUPPORT_EMAIL ? (
            <a
              href={`mailto:${SUPPORT_EMAIL}`}
              className="flex min-h-12 min-w-0 items-center gap-3 break-all rounded-2xl border border-border bg-surface px-4 text-sm font-semibold text-ink transition-all hover:bg-sand active:scale-[0.99]"
            >
              <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-sand text-primary">
                <Mail className="size-4" />
              </span>
              {SUPPORT_EMAIL}
            </a>
          ) : null}
          {!whatsappHref && !SUPPORT_PHONE && !SUPPORT_EMAIL ? (
            <p className="rounded-2xl bg-mist px-4 py-3 text-center text-caption text-ink-soft">
              Le support plateforme Sugu Express sera bientôt joignable directement ici.
            </p>
          ) : null}
        </div>
      </Sheet>
    </>
  );
}
