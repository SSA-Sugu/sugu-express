"use client";

/**
 * components/support/support-nav.tsx
 * Navigation horizontale de la console Support. Les onglets réservés au dev
 * principal (Sociétés, Équipe, Journal) ne sont pas rendus pour un admin
 * support — mais l'accès reste refusé côté SERVEUR par chaque page / action.
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Building2, History, LifeBuoy, UsersRound } from "lucide-react";
import { cn } from "@/lib/utils";

const NAV_LINKS = [
  { href: "/org", label: "Litiges", icon: LifeBuoy, exact: true, ownerOnly: false },
  { href: "/org/companies", label: "Sociétés", icon: Building2, exact: false, ownerOnly: true },
  { href: "/org/team", label: "Équipe", icon: UsersRound, exact: false, ownerOnly: true },
  { href: "/org/activity", label: "Journal", icon: History, exact: false, ownerOnly: true },
] as const;

export default function SupportNav({ isOwner }: { isOwner: boolean }) {
  const pathname = usePathname();
  const links = NAV_LINKS.filter((link) => isOwner || !link.ownerOnly);

  return (
    <nav
      aria-label="Navigation console Support"
      className="no-scrollbar flex items-center gap-1 overflow-x-auto"
    >
      {links.map(({ href, label, icon: Icon, exact }) => {
        const active = exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
        return (
          <Link
            key={href}
            href={href}
            aria-label={label}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex min-h-10 shrink-0 items-center gap-2 rounded-full px-3.5 py-1.5 text-sm font-semibold transition-all active:scale-95",
              active ? "bg-leaf-bright text-forest shadow-sm" : "text-white/70 hover:bg-white/10 hover:text-white"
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
