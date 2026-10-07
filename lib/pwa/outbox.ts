/**
 * lib/pwa/outbox.ts
 * File d'attente hors-ligne de l'espace livreur (localStorage).
 *
 * Règle d'honnêteté (spécification) : un point d'étape n'est JAMAIS affiché
 * comme confirmé tant que le serveur ne l'a pas enregistré. Hors-ligne,
 * l'action est mise en file (« En attente de synchronisation ») puis rejouée
 * au retour du réseau par le même chemin que l'action en ligne — la même
 * Server Action, avec les mêmes validations (ordre des jalons, appartenance).
 *
 * Module client uniquement (ne pas importer côté serveur).
 */
import type { Checkpoint } from "@/lib/sugu/employee/types";

export interface OutboxEntry {
  id: string;
  action: "advanceMission";
  deliveryId: string;
  checkpoint: Checkpoint;
  queuedAt: number;
}

const STORAGE_KEY = "sugu-employee-outbox-v1";

function read(): OutboxEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as OutboxEntry[]) : [];
  } catch {
    return [];
  }
}

function write(entries: OutboxEntry[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // Stockage plein / indisponible : la file reste en mémoire (perdue au
    // rechargement) — l'utilisateur est prévenu par le bandeau hors-ligne.
  }
  notify();
}

/* ── Abonnements (bandeau hors-ligne, compteur de synchronisation) ── */
const listeners = new Set<() => void>();

function notify(): void {
  listeners.forEach((listener) => listener());
}

/** S'abonne aux changements de la file. Retourne la fonction de désabonnement. */
export function subscribeOutbox(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Contenu courant de la file (du plus ancien au plus récent). */
export function listOutbox(): OutboxEntry[] {
  return read();
}

export function outboxCount(): number {
  return read().length;
}

/**
 * Met une action en file. Une action identique (même livraison + même jalon)
 * déjà en file n'est pas dupliquée.
 */
export function enqueueOutbox(entry: Omit<OutboxEntry, "id" | "queuedAt">): OutboxEntry {
  const entries = read();
  const existing = entries.find(
    (e) => e.action === entry.action && e.deliveryId === entry.deliveryId && e.checkpoint === entry.checkpoint
  );
  if (existing) return existing;

  const queued: OutboxEntry = {
    ...entry,
    id: `outbox-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    queuedAt: Date.now(),
  };
  write([...entries, queued]);
  return queued;
}

/** Retire une entrée (après synchronisation réussie). */
export function removeOutbox(id: string): void {
  write(read().filter((entry) => entry.id !== id));
}

/** Y a-t-il une action en file pour ce couple livraison / jalon ? */
export function isQueued(deliveryId: string, checkpoint: Checkpoint): boolean {
  return read().some((e) => e.deliveryId === deliveryId && e.checkpoint === checkpoint);
}
