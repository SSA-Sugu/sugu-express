"use client";

/**
 * components/support/credentials-card.tsx
 * Remise des identifiants créés / réinitialisés — affichés UNE SEULE FOIS.
 * Le mot de passe n'est jamais stocké : si cette carte est fermée, le dev doit
 * réinitialiser le mot de passe pour en obtenir un nouveau.
 *
 * Transmission : copie des champs, ou message WhatsApp pré-rempli (modifiable)
 * ouvert depuis l'application WhatsApp Business du support.
 */
import { useState } from "react";
import { Check, Copy, KeyRound, ShieldAlert, X } from "lucide-react";
import { Button, Card } from "@/components/ui";
import WhatsAppLink from "@/components/support/whatsapp-link";
import {
  companyCredentialsMessage,
  courierCredentialsMessage,
  formatPhoneDisplay,
  supportAdminCredentialsMessage,
} from "@/lib/sugu/support/whatsapp";
import type { IssuedCredentials } from "@/lib/sugu/support/types";

function CopyField({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  const [copied, setCopied] = useState(false);

  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Presse-papiers indisponible (contexte non sécurisé) : l'utilisateur copie à la main.
    }
  }

  return (
    <div className="grid gap-1">
      <p className="text-xs font-semibold uppercase tracking-wider text-ink-soft">{label}</p>
      <div className="flex items-center gap-2">
        <code
          className={`min-w-0 flex-1 truncate rounded-xl bg-mist px-3 py-2.5 text-sm text-ink ${mono ? "font-mono font-bold tracking-wide" : ""}`}
        >
          {value}
        </code>
        <Button type="button" size="icon-sm" variant="outline" onClick={copy} aria-label={`Copier ${label}`}>
          {copied ? <Check className="size-4 text-leaf" /> : <Copy className="size-4" />}
        </Button>
      </div>
    </div>
  );
}

export default function CredentialsCard({
  credentials,
  title,
  onClose,
}: {
  credentials: IssuedCredentials;
  title: string;
  onClose: () => void;
}) {
  const defaultMessage =
    credentials.kind === "company"
      ? companyCredentialsMessage({
          managerName: credentials.recipientName,
          companyName: credentials.label,
          email: credentials.loginIdentifier,
          password: credentials.password,
          loginUrl: credentials.loginUrl,
        })
      : credentials.kind === "courier"
        ? courierCredentialsMessage({
            courierName: credentials.recipientName,
            companyName: credentials.label,
            phone: credentials.recipientPhone,
            email: credentials.email,
            password: credentials.password,
            loginUrl: credentials.loginUrl,
          })
        : supportAdminCredentialsMessage({
            displayName: credentials.recipientName,
            email: credentials.loginIdentifier,
            password: credentials.password,
            loginUrl: credentials.loginUrl,
          });
  const [message, setMessage] = useState(defaultMessage);
  const courierUsesPhone = credentials.kind === "courier" && Boolean(credentials.recipientPhone);

  return (
    <Card className="grid gap-5 border-leaf/40 bg-leaf-tint p-5 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-leaf-soft text-leaf-deep">
            <KeyRound className="size-5" />
          </span>
          <div>
            <h3 className="text-h3 text-ink">{title}</h3>
            <p className="mt-0.5 text-sm text-ink-soft">
              {credentials.label} · {credentials.recipientName}
              {credentials.recipientPhone ? ` · ${formatPhoneDisplay(credentials.recipientPhone)}` : ""}
            </p>
          </div>
        </div>
        <Button type="button" size="icon-sm" variant="ghost" onClick={onClose} aria-label="Fermer">
          <X className="size-4" />
        </Button>
      </div>

      <p className="flex items-start gap-2 rounded-2xl border border-destructive/20 bg-destructive/5 px-4 py-3 text-caption font-semibold text-destructive">
        <ShieldAlert className="mt-0.5 size-4 shrink-0" />
        {credentials.kind === "company" || credentials.kind === "courier"
          ? "Ce mot de passe temporaire n'est affiché qu'une seule fois. La personne devra créer son propre mot de passe à sa première connexion."
          : "Ce mot de passe n'est affiché qu'une seule fois et n'est pas conservé. Transmettez-le maintenant ; sinon, réinitialisez-le plus tard."}
      </p>

      <div className="grid gap-3 sm:grid-cols-2">
        <CopyField
          label={courierUsesPhone ? "Téléphone de connexion" : "Email de connexion"}
          value={
            credentials.kind === "courier"
              ? credentials.loginIdentifier
              : (credentials.email ?? credentials.loginIdentifier)
          }
        />
        {credentials.kind === "courier" && credentials.recipientPhone && credentials.email ? (
          <CopyField label="Email (facultatif)" value={credentials.email} />
        ) : null}
        <CopyField label="Mot de passe temporaire" value={credentials.password} mono />
      </div>

      <div className="grid gap-2">
        <label htmlFor="credentials-message" className="text-xs font-semibold uppercase tracking-wider text-ink-soft">
          Message WhatsApp (modifiable)
        </label>
        <textarea
          id="credentials-message"
          value={message}
          onChange={(event) => setMessage(event.target.value)}
          rows={8}
          className="w-full resize-y rounded-xl border border-input bg-surface px-4 py-3 text-sm text-ink outline-none focus-visible:border-primary focus-visible:ring-[3px] focus-visible:ring-primary/20"
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <WhatsAppLink phone={credentials.recipientPhone} text={message} variant="solid">
          Envoyer par WhatsApp
        </WhatsAppLink>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => navigator.clipboard?.writeText(message).catch(() => undefined)}
          className="gap-1.5"
        >
          <Copy className="size-4" />
          Copier le message
        </Button>
        <Button type="button" size="sm" variant="forest" onClick={onClose} className="ml-auto">
          J&apos;ai transmis les accès
        </Button>
      </div>
    </Card>
  );
}
