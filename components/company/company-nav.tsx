"use client";

/**
 * components/company/company-nav.tsx
 * Navigation horizontale de l'espace gestionnaire (4 sections).
 * Élément actif : pastille arrondie vert forêt. Reproduit l'organisation de la
 * référence visuelle approuvée, avec le brand Sugu Express.
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Banknote, BarChart3, LayoutDashboard, Store, Users } from "lucide-react";
import { cn } from "@/lib/utils";

const NAV_LINKS = [
  { href: "/company", label: "Tableau de bord", icon: LayoutDashboard, exact: true },
  { href: "/company/employees", label: "Équipe", icon: Users, exact: false },
  { href: "/company/reconciliations", label: "Rapprochement", icon: Banknote, exact: false },
  { href: "/company/stats", label: "Statistiques", icon: BarChart3, exact: false },
  { href: "/company/clients", label: "Clients", icon: Store, exact: false },
] as const;

export default function CompanyNav() {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Navigation espace gestionnaire"
      className="no-scrollbar flex items-center gap-1 overflow-x-auto"
    >
      {NAV_LINKS.map(({ href, label, icon: Icon, exact }) => {
        const active = exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);

        return (
          <Link
            key={href}
            href={href}
            aria-label={label}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex min-h-10 shrink-0 items-center gap-2 rounded-full px-3.5 py-1.5 text-sm font-semibold transition-all active:scale-95",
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
