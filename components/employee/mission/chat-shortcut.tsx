"use client";

/**
 * components/employee/mission/chat-shortcut.tsx
 * Raccourci « Contacter le marchand » d'une mission. Le coursier n'échange
 * dans l'application qu'avec la boutique de retrait (migration 007) : il n'y a
 * plus de fil « client », le destinataire se contacte par appel téléphonique.
 * Ouvre (ou crée) le fil marchand côté serveur — appartenance vérifiée — puis
 * redirige vers la page conversation.
 */
import { useTransition } from "react";
import { Loader2, MessageCircle } from "lucide-react";
import { openMissionChat } from "@/lib/sugu/employee/actions";

export default function ChatShortcut({
  deliveryId,
  label,
}: {
  deliveryId: string;
  label: string;
}) {
  const [pending, startTransition] = useTransition();

  return (
    <button
      type="button"
      onClick={() => startTransition(() => openMissionChat(deliveryId))}
      disabled={pending}
      aria-label={label}
      className="flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-full bg-sand px-3 text-caption font-semibold text-ink transition-all hover:bg-sand-strong active:scale-95 disabled:opacity-60"
    >
      {pending ? <Loader2 className="size-3.5 animate-spin" /> : <MessageCircle className="size-3.5" />}
      {label}
    </button>
  );
}
