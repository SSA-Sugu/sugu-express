"use client";

/**
 * components/employee/sheet.tsx
 * Feuille modale basse (bottom sheet) de l'espace livreur — utilisée pour les
 * écrans contextuels (navigation externe, signalement, fiche client, aide).
 * Cohérente avec le langage visuel Sugu : grands rayons, ombre douce, entrée
 * « fade-up » au ressort, fond estompé. Fermeture : bouton, Échap, ou tap sur
 * le voile. Respecte `prefers-reduced-motion` (keyframes globaux déjà réduits).
 */
import { useEffect, type ReactNode } from "react";
import { X } from "lucide-react";

export default function Sheet({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={title}>
      <button
        type="button"
        aria-label="Fermer"
        onClick={onClose}
        className="absolute inset-0 cursor-default bg-ink/30 backdrop-blur-[2px]"
      />
      <div className="absolute inset-x-0 bottom-0 mx-auto w-full max-w-[430px] animate-fade-up rounded-t-3xl border border-border bg-surface p-5 pb-[calc(1.25rem_+_env(safe-area-inset-bottom))] shadow-lift">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-h3 text-ink">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer la fenêtre"
            className="flex size-9 shrink-0 items-center justify-center rounded-full bg-sand text-ink-soft transition-all hover:bg-sand-strong active:scale-95"
          >
            <X className="size-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
