"use client";

/**
 * components/company/company-nav.tsx
 * Navigation horizontale de l'espace gestionnaire (5 sections).
 * Élément actif : pastille arrondie vert forêt. Reproduit l'organisation de la
 * référence visuelle approuvée, avec le brand Sugu Express.
 */
import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BarChart3, LayoutDashboard, Settings, Store, Users } from "lucide-react";
import { cn } from "@/lib/utils";

const NAV_LINKS = [
  { href: "/company", label: "Tableau de bord", icon: LayoutDashboard, exact: true },
  { href: "/company/employees", label: "Équipe", icon: Users, exact: false },
  { href: "/company/stats", label: "Statistiques", icon: BarChart3, exact: false },
  { href: "/company/clients", label: "Clients", icon: Store, exact: false },
  { href: "/company/settings", label: "Paramètres", icon: Settings, exact: false },
] as const;

export default function CompanyNav() {
  const pathname = usePathname();
  const activeRef = useRef<HTMLAnchorElement>(null);

  // Avec cinq onglets, l'onglet actif peut sortir du rail sur mobile :
  // on le ramène dans la zone visible sans déplacer la page verticalement.
  useEffect(() => {
    activeRef.current?.scrollIntoView({ inline: "nearest", block: "nearest", behavior: "auto" });
  }, [pathname]);

  return (
    <nav
      aria-label="Navigation espace gestionnaire"
      className="no-scrollbar flex min-w-0 items-center gap-1 overflow-x-auto"
    >
      {NAV_LINKS.map(({ href, label, icon: Icon, exact }) => {
        const active = exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);

        return (
          <Link
            key={href}
            href={href}
            ref={active ? activeRef : undefined}
            aria-label={label}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex min-h-10 shrink-0 items-center gap-2 rounded-full px-3.5 py-1.5 text-sm font-semibold transition-colors active:scale-95",
              active
                ? "bg-leaf-bright text-forest shadow-sm"
                : "text-white/70 hover:bg-white/10 hover:text-white"
            )}
          >
            <Icon className="size-4" strokeWidth={active ? 2.2 : 1.8} />
            <span className="hidden sm:inline">{label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
