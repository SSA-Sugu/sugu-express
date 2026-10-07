/**
 * lib/pwa/chat-seen.ts
 * Curseurs de lecture locaux des fils de discussion de l'espace livreur.
 *
 * Le schéma ne comporte pas de curseur de lecture par participant : le point
 * « non lu » de la liste Messages est donc calculé côté appareil, en comparant
 * l'horodatage du dernier message entrant au curseur `lastSeen` conservé en
 * localStorage. Aucune donnée ne quitte l'appareil ; au pire (stockage
 * indisponible), un fil apparaît non lu — jamais l'inverse trompeur côté
 * serveur.
 *
 * Module client uniquement (ne pas importer côté serveur).
 */

export type ChatSeenMap = Record<string, string>;

const STORAGE_KEY = "sugu-employee-chat-seen-v1";

/** Événement fenêtre émis quand un curseur change (la liste se rafraîchit). */
export const CHAT_SEEN_EVENT = "sugu:chat-seen";

/** Curseurs courants (conversationId → horodatage ISO du dernier message vu). */
export function readChatSeen(): ChatSeenMap {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as ChatSeenMap)
      : {};
  } catch {
    return {};
  }
}

/**
 * Marque un fil comme lu jusqu'à `at` (par défaut : maintenant). On retient
 * l'horodatage du dernier élément plutôt que l'heure de lecture afin qu'un
 * message arrivé pendant la lecture reste compté comme non lu.
 */
export function markConversationSeen(conversationId: string, at?: string): void {
  if (typeof window === "undefined") return;
  const map = readChatSeen();
  map[conversationId] = at ?? new Date().toISOString();
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Stockage plein / indisponible : le fil restera marqué non lu — sans
    // conséquence métier.
  }
  window.dispatchEvent(new Event(CHAT_SEEN_EVENT));
}
