"use client";

/**
 * components/employee/messages-view.tsx
 * Liste des fils de discussion du coursier — UNIQUEMENT les marchands (boutique
 * de retrait), scopés par livraison : c'est le seul interlocuteur du coursier
 * dans Sugu Express (migration 007). Les fils de la mission active arrivent en
 * tête (tri serveur). Chaque ligne : initiale, nom, pastille « Marchand »,
 * référence de course, aperçu du dernier message, heure relative et point
 * « non lu ».
 *
 * Le point « non lu » est purement local à l'appareil (curseur lastSeen en
 * localStorage — aucun curseur de lecture n'existe en base) et ne compte que
 * les messages ENTRANTS (jamais ceux écrits par le coursier).
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import { MessageCircle, Store } from "lucide-react";
import type { ConversationSummary } from "@/lib/sugu/employee/types";
import { formatRelative } from "@/lib/sugu/format";
import { CHAT_SEEN_EVENT, readChatSeen, type ChatSeenMap } from "@/lib/pwa/chat-seen";
import { Avatar, Badge, EmptyState } from "@/components/ui";
import { cn } from "@/lib/utils";

/** Non lu = dernier message entrant postérieur au curseur local. */
function isUnread(conversation: ConversationSummary, seen: ChatSeenMap): boolean {
  if (!conversation.lastMessage || !conversation.lastMessageAt) return false;
  if (conversation.lastSenderRole === "employee") return false;
  const seenAt = seen[conversation.id];
  if (!seenAt) return true;
  return new Date(conversation.lastMessageAt).getTime() > new Date(seenAt).getTime();
}

export default function MessagesView({ conversations }: { conversations: ConversationSummary[] }) {
  const [seen, setSeen] = useState<ChatSeenMap>({});

  useEffect(() => {
    const refresh = () => setSeen(readChatSeen());
    refresh();
    window.addEventListener("focus", refresh);
    window.addEventListener(CHAT_SEEN_EVENT, refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      window.removeEventListener(CHAT_SEEN_EVENT, refresh);
    };
  }, []);

  if (conversations.length === 0) {
    return (
      <EmptyState
        icon={MessageCircle}
        title="Aucune conversation pour le moment"
        hint="Les échanges avec les marchands apparaîtront ici dès votre première mission."
      />
    );
  }

  return (
    <ul className="grid w-full min-w-0 grid-cols-1 gap-2.5 overflow-x-clip">
      {conversations.map((conversation) => {
        const unread = isUnread(conversation, seen);
        return (
          <li key={conversation.id} className="min-w-0">
            <Link
              href={`/employee/messages/${conversation.id}`}
              className="flex w-full min-w-0 items-center gap-2 overflow-hidden rounded-2xl border border-border bg-surface px-3 py-3 shadow-card transition-all hover:shadow-lift active:scale-[0.99] sm:gap-3 sm:px-4"
            >
              <Avatar name={conversation.title} size="md" />
              <div className="min-w-0 flex-1">
                <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold text-ink">{conversation.title}</span>
                  <Badge variant="secondary" className="max-w-[36vw] truncate sm:max-w-none">
                    <Store className="size-3 shrink-0" />
                    <span className="truncate">Marchand</span>
                  </Badge>
                </p>
                <p
                  className={cn(
                    "mt-0.5 truncate text-caption",
                    unread ? "font-semibold text-ink" : "text-ink-soft"
                  )}
                >
                  {conversation.orderRef ? `${conversation.orderRef} · ` : ""}
                  {conversation.lastMessage ?? "Conversation ouverte"}
                </p>
              </div>
              <div className="flex min-w-0 max-w-[26vw] shrink-0 flex-col items-end gap-1.5 sm:max-w-none">
                <span className="max-w-full truncate whitespace-nowrap text-[11px] text-ink-soft">{formatRelative(conversation.lastMessageAt)}</span>
                {conversation.activeMission ? (
                  <Badge variant="success" className="max-w-full truncate">En cours</Badge>
                ) : unread ? (
                  <span role="img" aria-label="Message non lu" className="size-2 shrink-0 rounded-full bg-leaf" />
                ) : null}
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
