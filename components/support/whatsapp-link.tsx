/**
 * components/support/whatsapp-link.tsx
 * Lien WhatsApp (`wa.me`) pré-rempli. Ouvre la conversation dans l'application
 * WhatsApp Business connectée au numéro du support ; le message reste
 * modifiable avant l'envoi. Sans numéro valide : rien n'est rendu (jamais de
 * faux lien). Composant « server-safe » (aucun hook).
 */
import type { ReactNode } from "react";
import { MessageCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { whatsappLink } from "@/lib/sugu/support/whatsapp";

export default function WhatsAppLink({
  phone,
  text,
  children,
  variant = "pill",
  className,
}: {
  phone: string | null | undefined;
  text?: string;
  children?: ReactNode;
  /** `pill` = pastille compacte ; `solid` = bouton vert plein. */
  variant?: "pill" | "solid";
  className?: string;
}) {
  const href = whatsappLink(phone, text);
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(
        "inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full text-caption font-semibold transition-all active:scale-[0.97] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/30",
        variant === "solid"
          ? "h-10 bg-leaf px-4 text-sm text-white shadow-card hover:bg-leaf-deep"
          : "h-8 border border-border bg-surface px-3 text-ink hover:bg-sand",
        className
      )}
    >
      <MessageCircle className="size-3.5" />
      {children ?? "WhatsApp"}
    </a>
  );
}
