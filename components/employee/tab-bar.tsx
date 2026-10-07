"use client";

/**
 * components/employee/tab-bar.tsx
 * Barre de navigation inférieure de la PWA livreur — exactement 4
 * destinations primaires (spécification) : Missions, Clients, Messages,
 * Profil. Élément actif : texte vert forêt + point ; cibles tactiles ≥ 48px ;
 * labels d'accessibilité explicites. Aucune 5e entrée (pas d'accueil, pas
 * d'historique, pas de réglages) : les écrans secondaires restent des fiches.
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { MessageCircle, Route, User, Users } from "lucide-react";
import { cn } from "@/lib/utils";

const TABS = [
  { href: "/employee", label: "Missions", icon: Route, exact: true },
  { href: "/employee/clients", label: "Clients", icon: Users, exact: false },
  { href: "/employee/messages", label: "Messages", icon: MessageCircle, exact: false },
  { href: "/employee/profil", label: "Profil", icon: User, exact: false },
] as const;

export default function EmployeeTabBar() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Navigation principale espace livreur"
      className="fixed inset-x-0 bottom-0 z-40 mx-auto box-border w-full max-w-[430px] min-w-0 overflow-hidden border-t border-border bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur sm:border-x sm:border-sand"
    >
      <div className="grid w-full min-w-0 grid-cols-4">
        {TABS.map(({ href, label, icon: Icon, exact }) => {
          const active = exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
          return (
            <Link
              key={href}
              href={href}
              aria-label={label}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex min-h-14 w-full min-w-0 flex-col items-center justify-center gap-1 px-1 pt-1 text-[11px] font-semibold transition-colors active:scale-95",
                active ? "text-forest" : "text-ink-soft hover:text-ink"
              )}
            >
              <Icon className="size-5 shrink-0" strokeWidth={active ? 2.2 : 1.8} />
              <span className="max-w-full truncate">{label}</span>
              <span
                aria-hidden
                className={cn("size-1 rounded-full transition-colors", active ? "bg-forest" : "bg-transparent")}
              />
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
