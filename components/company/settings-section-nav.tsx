"use client";

/**
 * components/company/settings-section-nav.tsx
 * Repère de lecture des Paramètres : rail vertical collant sur desktop,
 * pastilles horizontales collantes sur mobile. Le suivi de section est
 * purement visuel — les liens restent des ancres natives, donc la navigation
 * fonctionne sans JavaScript.
 */
import { useEffect, useRef, useState } from "react";
import { Banknote, Building2, ShieldCheck, UserRound, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

const SECTIONS: ReadonlyArray<{ id: string; label: string; icon: LucideIcon }> = [
  { id: "profil", label: "Profil", icon: UserRound },
  { id: "societe", label: "Société", icon: Building2 },
  { id: "securite", label: "Sécurité", icon: ShieldCheck },
  { id: "rapprochement", label: "Rapprochement", icon: Banknote },
];

export default function SettingsSectionNav() {
  const [active, setActive] = useState<string>(SECTIONS[0].id);
  const activePillRef = useRef<HTMLAnchorElement>(null);

  // Sur mobile, les quatre pastilles peuvent dépasser la largeur du rail :
  // la pastille active reste visible pendant la lecture, sans bouger la page.
  useEffect(() => {
    activePillRef.current?.scrollIntoView({
      inline: "nearest",
      block: "nearest",
      behavior: "auto",
    });
  }, [active]);

  useEffect(() => {
    let frame = 0;

    const update = () => {
      // Le repère passe sous l'en-tête fixe et sous les pastilles mobiles.
      const marker = window.scrollY + 140;
      let current = SECTIONS[0].id;
      for (const { id } of SECTIONS) {
        const element = document.getElementById(id);
        if (!element) continue;
        const top = element.getBoundingClientRect().top + window.scrollY;
        if (top <= marker) current = id;
      }
      setActive(current);
    };

    const onScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        update();
      });
    };

    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("hashchange", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("hashchange", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <>
      {/* Mobile : pastilles collantes sous l'en-tête. */}
      <nav
        aria-label="Sections des paramètres"
        className="sticky top-16 z-10 -mx-4 mb-6 border-b border-border bg-canvas/95 px-4 py-2 backdrop-blur-sm sm:-mx-8 sm:px-8 lg:hidden"
      >
        <ul className="no-scrollbar flex items-center gap-1 overflow-x-auto">
          {SECTIONS.map(({ id, label, icon: Icon }) => {
            const current = active === id;
            return (
              <li key={id}>
                <a
                  href={`#${id}`}
                  ref={current ? activePillRef : undefined}
                  aria-current={current ? "location" : undefined}
                  className={cn(
                    "flex min-h-9 shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold transition-colors active:scale-95",
                    current
                      ? "bg-forest text-white"
                      : "text-ink-soft hover:bg-sand hover:text-ink"
                  )}
                >
                  <Icon className="size-4" strokeWidth={current ? 2.2 : 1.8} />
                  {label}
                </a>
              </li>
            );
          })}
        </ul>
      </nav>

      {/* Desktop : rail vertical collant. */}
      <nav
        aria-label="Sections des paramètres"
        className="sticky top-24 hidden self-start lg:block"
      >
        <p className="px-3 pb-2 text-xs font-medium text-ink-soft">Sur cette page</p>
        <ul className="flex flex-col gap-1">
          {SECTIONS.map(({ id, label, icon: Icon }) => {
            const current = active === id;
            return (
              <li key={id}>
                <a
                  href={`#${id}`}
                  aria-current={current ? "location" : undefined}
                  className={cn(
                    "flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm transition-colors",
                    current
                      ? "bg-forest-muted font-semibold text-forest"
                      : "text-ink-soft hover:bg-mist hover:text-ink"
                  )}
                >
                  <Icon className="size-4 shrink-0" strokeWidth={current ? 2.2 : 1.8} />
                  {label}
                </a>
              </li>
            );
          })}
        </ul>
      </nav>
    </>
  );
}
