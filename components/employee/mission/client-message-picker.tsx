"use client";

/**
 * components/employee/mission/client-message-picker.tsx
 * Choix du canal pour « Contacter le client » : WhatsApp OU SMS natif.
 * Les deux ouvrent l'application externe correspondante — jamais un fil
 * intégré (le destinataire n'a aucun fil dans Sugu, migration 007).
 * Même langage visuel que NavigationPicker (bouton pilule + bottom sheet).
 */
import { useState } from "react";
import { Mail, MessageCircle } from "lucide-react";
import Sheet from "@/components/employee/sheet";

function smsHref(phone: string): string {
  return `sms:${phone.replace(/\s+/g, "")}`;
}

function whatsAppHref(phone: string): string {
  return `https://wa.me/${phone.replace(/\D/g, "")}`;
}

export default function ClientMessagePicker({
  phone,
  clientName,
}: {
  phone: string;
  clientName: string;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`Contacter ${clientName} par message`}
        className="flex min-h-10 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-full bg-sand px-3 text-center text-caption font-semibold leading-tight text-ink transition-all hover:bg-sand-strong active:scale-95"
      >
        <MessageCircle className="size-3.5 shrink-0" />
        Contacter le client
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title={`Contacter ${clientName}`}>
        <div className="grid gap-2.5">
          <a
            href={whatsAppHref(phone)}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-12 items-center justify-center gap-2 rounded-full bg-forest px-5 text-sm font-semibold text-white shadow-card transition-all hover:bg-forest-deep active:scale-[0.97]"
          >
            <MessageCircle className="size-4" />
            WhatsApp
          </a>
          <a
            href={smsHref(phone)}
            className="flex min-h-12 items-center justify-center gap-2 rounded-full border border-border bg-surface px-5 text-sm font-semibold text-ink transition-all hover:bg-sand active:scale-[0.97]"
          >
            <Mail className="size-4" />
            SMS
          </a>
          <p className="pt-1 text-center text-caption text-ink-soft">
            Choisissez WhatsApp ou SMS&nbsp;: cela ouvre l&apos;application correspondante, pas une
            conversation dans Sugu.
          </p>
        </div>
      </Sheet>
    </>
  );
}
