/**
 * components/support/contact-support-link.tsx
 * « Contacter le support » pour les gestionnaires (en-tête). Le numéro est le
 * numéro WhatsApp Business UNIQUE du support, configuré par le dev principal
 * (`platform_settings.support_whatsapp_number`). Sans numéro configuré, rien
 * n'est affiché : jamais de faux numéro.
 */
import { Headset } from "lucide-react";
import { contactSupportMessage, whatsappLink } from "@/lib/sugu/support/whatsapp";

export default function ContactSupportLink({
  phone,
  context,
}: {
  phone: string | null;
  /** Contexte ajouté au message pré-rempli (ex. nom de la société). */
  context?: string;
}) {
  const href = whatsappLink(phone, contactSupportMessage(context));
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      title="Écrire au support Sugu sur WhatsApp"
      className="flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-caption font-semibold text-white/80 shadow-xs transition-colors hover:bg-white/20 hover:text-white"
    >
      <Headset className="size-3.5" />
      <span className="hidden min-[480px]:inline">Support</span>
    </a>
  );
}
