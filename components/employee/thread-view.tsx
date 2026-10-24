"use client";

/**
 * components/employee/thread-view.tsx
 * Fil de conversation détaillé — écran de soutien de l'onglet Messages (pas
 * un onglet lui-même). Le coursier n'échange dans l'app qu'avec LE MARCHAND
 * (boutique de retrait, migration 007) : l'en-tête affiche donc toujours un fil
 * « Marchand » (en-tête compact : participant, référence, statut de la
 * mission), bulles sobres, lignes système reconstituées depuis les jalons
 * horodatés (« Commande récupérée à 12:42 »), actions rapides (appel, retour à
 * la mission, signalement) et composition via la Server Action
 * `sendEmployeeMessage`.
 *
 * L'ouverture du fil pose le curseur de lecture LOCAL (localStorage) qui
 * éteint le point « non lu » de la liste — aucune écriture serveur pour ça.
 */
import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Loader2, Lock, Phone, Route, Send, Store } from "lucide-react";
import type { ThreadView as ThreadViewData } from "@/lib/sugu/employee/types";
import { sendEmployeeMessage } from "@/lib/sugu/employee/actions";
import { isReadOnlyStatus } from "@/lib/sugu/employee/types";
import { markConversationSeen } from "@/lib/pwa/chat-seen";
import { formatTime } from "@/lib/sugu/format";
import { Avatar, Badge, Input } from "@/components/ui";
import IssueSheet from "@/components/employee/mission/issue-sheet";
import { cn } from "@/lib/utils";

const STATUS_LABELS: Record<string, string> = {
  requested: "En attente de société",
  pending_company_confirm: "Confirmation société…",
  assigned: "Mission en cours",
  delivered: "Livrée",
  closed: "Clôturée",
  no_capacity: "Aucune capacité",
  otp_pending_support: "Assistance Sugu requise",
  returned: "Retournée au marchand",
  cancelled: "Annulée (commande annulée)",
  incident: "Incident en cours",
};

export default function ThreadView({ thread }: { thread: ThreadViewData }) {
  const router = useRouter();
  const { conversation, items } = thread;
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const bottomRef = useRef<HTMLDivElement>(null);

  const latestAt = items.length > 0 ? items[items.length - 1].at : null;

  // Curseur de lecture local + ancre en bas de fil à l'arrivée de messages.
  useEffect(() => {
    markConversationSeen(conversation.id, latestAt ?? undefined);
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [conversation.id, latestAt]);

  function send() {
    const content = draft.trim();
    if (!content || pending) return;
    setError(null);
    startTransition(async () => {
      const result = await sendEmployeeMessage(conversation.id, content);
      if (!result.ok) {
        setError(result.error === "forbidden" ? "Session expirée — reconnectez-vous." : result.error);
        return;
      }
      setDraft("");
      router.refresh();
    });
  }

  const KindIcon = Store;
  // Après clôture, le fil passe en lecture seule (FR-17, BR-16) — la règle est
  // aussi appliquée côté serveur par `sendEmployeeMessage`.
  const readOnly = isReadOnlyStatus(conversation.missionStatus);

  return (
    <div className="flex min-h-[calc(100dvh_-_3.5rem_-_env(safe-area-inset-bottom))] w-full min-w-0 flex-col overflow-x-clip">
      {/* En-tête compact : participant, nature du fil, statut de la mission */}
      <header className="sticky top-0 z-30 border-b border-border bg-canvas/95 backdrop-blur">
        <div className="flex items-center gap-3 px-5 pb-2.5 pt-4">
          <Link
            href="/employee/messages"
            aria-label="Retour aux messages"
            className="flex size-9 shrink-0 items-center justify-center rounded-full bg-sand text-ink transition-all hover:bg-sand-strong active:scale-95"
          >
            <ArrowLeft className="size-4" />
          </Link>
          <Avatar name={conversation.title} size="md" />
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-sm font-bold text-ink">{conversation.title}</h1>
            <p className="mt-1 flex flex-wrap items-center gap-1.5">
              <Badge variant="secondary">
                <KindIcon className="size-3" />
                Marchand
              </Badge>
              {conversation.orderRef ? (
                <span className="text-caption text-ink-soft">{conversation.orderRef}</span>
              ) : null}
              {conversation.missionStatus ? (
                <Badge variant={conversation.activeMission ? "success" : "secondary"}>
                  {STATUS_LABELS[conversation.missionStatus] ?? conversation.missionStatus}
                </Badge>
              ) : null}
            </p>
          </div>
        </div>

        {/* Actions rapides : appel, retour à la mission, signalement */}
        {conversation.phone || conversation.activeMission ? (
          <div className="flex items-center gap-2 overflow-x-auto px-5 pb-3">
            {conversation.phone ? (
              <a
                href={`tel:${conversation.phone.replace(/\s+/g, "")}`}
                className="flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border border-border bg-surface px-3.5 text-caption font-semibold text-ink transition-all hover:bg-sand active:scale-95"
              >
                <Phone className="size-3.5" />
                Appeler
              </a>
            ) : null}
            {conversation.activeMission ? (
              <Link
                href="/employee"
                className="flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border border-border bg-surface px-3.5 text-caption font-semibold text-ink transition-all hover:bg-sand active:scale-95"
              >
                <Route className="size-3.5" />
                Retour à la mission
              </Link>
            ) : null}
            {conversation.activeMission && conversation.deliveryId ? (
              <IssueSheet deliveryId={conversation.deliveryId} hasIncident={false} />
            ) : null}
          </div>
        ) : null}
      </header>

      {/* Messages + lignes système (jalons horodatés, audit) */}
      <div className="grid min-w-0 grid-cols-1 flex-1 content-start gap-2 px-5 py-4">
        {items.length === 0 ? (
          <p className="rounded-2xl bg-mist px-4 py-3 text-center text-caption text-ink-soft">
            Aucun message pour l&apos;instant. Dites bonjour pour démarrer l&apos;échange.
          </p>
        ) : (
          items.map((item) =>
            item.kind === "system" ? (
              <p key={item.id} className="py-1 text-center">
                <span className="inline-block rounded-full bg-mist px-3 py-1 text-[11px] font-medium text-ink-soft">
                  {item.content}
                </span>
              </p>
            ) : (
              <div key={item.id} className={cn("flex", item.mine ? "justify-end" : "justify-start")}>
                <div
                  className={cn(
                    "max-w-[80%] rounded-2xl px-3.5 py-2.5 text-sm leading-5 shadow-card",
                    item.mine
                      ? "rounded-br-md bg-forest text-white"
                      : "rounded-bl-md border border-border bg-surface text-ink"
                  )}
                >
                  <p className="whitespace-pre-wrap break-words">{item.content}</p>
                  <p
                    className={cn(
                      "mt-1 text-right text-[10px]",
                      item.mine ? "text-white/70" : "text-ink-soft"
                    )}
                  >
                    {formatTime(item.at)}
                  </p>
                </div>
              </div>
            )
          )
        )}
        <div ref={bottomRef} />
      </div>

      {/* Composition — collée au-dessus de la barre d'onglets */}
      <div className="sticky bottom-[calc(3.5rem_+_env(safe-area-inset-bottom))] z-30 mt-auto bg-canvas px-5 pb-3 pt-2">
        {readOnly ? (
          <p
            role="status"
            className="flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-mist px-4 text-center text-caption font-semibold text-ink-soft"
          >
            <Lock className="size-3.5 shrink-0" />
            Conversation en lecture seule — la mission est terminée.
          </p>
        ) : (
          <>
            {error ? (
              <p role="alert" className="mb-2 text-caption font-semibold text-destructive">
                {error}
              </p>
            ) : null}
            <form
              onSubmit={(event) => {
                event.preventDefault();
                send();
              }}
              className="flex items-center gap-2"
            >
              <Input
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                placeholder="Écrire un message…"
                aria-label="Écrire un message"
                maxLength={1000}
                enterKeyHint="send"
              />
              <button
                type="submit"
                disabled={pending || !draft.trim()}
                aria-label="Envoyer le message"
                className="flex size-12 shrink-0 items-center justify-center rounded-full bg-forest text-white shadow-card transition-all hover:bg-forest-deep active:scale-95 disabled:opacity-50"
              >
                {pending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
