/**
 * components/ui.tsx
 * Primitives UI Sugu Express — thème clair « Forêt & Corail ».
 * surfaces blanches, filets sable chaud, ombres douces, coins arrondis (3xl),
 * boutons pilule, vert forêt pour la navigation/les surbrillances, corail en
 * accent d'action. Sans dépendance externe (pas de cva/radix) — objets de
 * variantes simples + `cn`.
 *
 * Ce module reste « server-safe » (aucun gestionnaire d'événement interne) :
 * il peut être importé tanto par des Server Components que par des Client
 * Components. L'interactivité (clics) est apportée par les composants clients
 * qui consomment ces primitives.
 */
import type { ReactNode, ComponentProps } from "react";
import type { LucideIcon } from "lucide-react";
import { Lock, LogOut, User } from "lucide-react";
import { cn } from "@/lib/utils";
import { signOut } from "@/lib/auth/actions";

/* ─────────────────────────────────────────────────────────────
   Button
   ───────────────────────────────────────────────────────────── */
type ButtonVariant = "default" | "outline" | "secondary" | "ghost" | "destructive" | "forest" | "link";
type ButtonSize = "default" | "sm" | "xs" | "lg" | "icon" | "icon-sm";

const BUTTON_BASE =
  "inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-full text-sm font-semibold whitespace-nowrap transition-all duration-200 outline-none active:scale-[0.97] focus-visible:ring-[3px] focus-visible:ring-primary/30 disabled:pointer-events-none disabled:opacity-40";

const BUTTON_VARIANT: Record<ButtonVariant, string> = {
  default: "bg-primary text-primary-foreground shadow-card hover:bg-leaf-deep",
  forest: "bg-forest text-white shadow-card hover:bg-forest-deep",
  outline: "border border-border bg-surface text-ink hover:bg-sand",
  secondary: "bg-sand text-ink hover:bg-sand-strong",
  ghost: "text-ink hover:bg-sand",
  destructive: "bg-destructive text-destructive-foreground hover:bg-destructive/90",
  link: "text-primary underline-offset-4 hover:underline active:scale-100",
};

const BUTTON_SIZE: Record<ButtonSize, string> = {
  default: "h-11 px-5",
  sm: "h-9 gap-1.5 px-4",
  xs: "h-7 gap-1 px-3 text-caption",
  lg: "h-12 px-6 text-body",
  icon: "size-11",
  "icon-sm": "size-9",
};

export function Button({
  className,
  variant = "default",
  size = "default",
  ...props
}: ComponentProps<"button"> & { variant?: ButtonVariant; size?: ButtonSize }) {
  return (
    <button
      data-slot="button"
      className={cn(BUTTON_BASE, BUTTON_VARIANT[variant], BUTTON_SIZE[size], className)}
      {...props}
    />
  );
}

/* ─────────────────────────────────────────────────────────────
   Badge
   ───────────────────────────────────────────────────────────── */
type BadgeVariant =
  | "default"
  | "accent"
  | "success"
  | "warning"
  | "secondary"
  | "destructive"
  | "outline"
  | "forest"
  | "ghost";

const BADGE_VARIANT: Record<BadgeVariant, string> = {
  default: "bg-forest text-white",
  accent: "bg-primary/10 text-primary",
  success: "bg-emerald-50 text-emerald-700",
  warning: "bg-forest text-white",
  secondary: "bg-sand text-ink-soft",
  destructive: "bg-destructive/10 text-destructive",
  outline: "border border-border bg-surface text-ink",
  forest: "bg-forest text-white",
  ghost: "text-ink-soft",
};

export function Badge({
  className,
  variant = "secondary",
  ...props
}: ComponentProps<"span"> & { variant?: BadgeVariant }) {
  return (
    <span
      data-slot="badge"
      className={cn(
        "inline-flex w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-full px-2.5 py-1 text-caption font-semibold whitespace-nowrap transition-colors",
        BADGE_VARIANT[variant],
        className
      )}
      {...props}
    />
  );
}

/* ─────────────────────────────────────────────────────────────
   Input / Select / Field
   ───────────────────────────────────────────────────────────── */
const CONTROL_BASE =
  "w-full min-w-0 rounded-xl border border-input bg-surface px-4 text-ink transition-[border-color,box-shadow] outline-none placeholder:text-ink-soft/60 disabled:pointer-events-none disabled:opacity-50 focus-visible:border-primary focus-visible:ring-[3px] focus-visible:ring-primary/20";

export function Input({
  className,
  size = "default",
  ...props
}: Omit<ComponentProps<"input">, "size"> & { size?: "default" | "sm" }) {
  return (
    <input
      data-slot="input"
      className={cn(CONTROL_BASE, size === "sm" ? "h-10 text-sm" : "h-12 text-body", className)}
      {...props}
    />
  );
}

export function Select({
  className,
  size = "default",
  ...props
}: Omit<ComponentProps<"select">, "size"> & { size?: "default" | "sm" }) {
  return (
    <select
      data-slot="select"
      className={cn(
        CONTROL_BASE,
        "cursor-pointer appearance-none bg-[length:16px] bg-[right_0.9rem_center] bg-no-repeat pr-10 font-medium",
        size === "sm" ? "h-10 text-sm" : "h-12 text-body",
        className
      )}
      style={{
        backgroundImage:
          "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%23756d68' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")",
      }}
      {...props}
    />
  );
}

export function Field({
  label,
  htmlFor,
  hint,
  children,
}: {
  label: string;
  htmlFor?: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div>
      <label
        htmlFor={htmlFor}
        className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-soft"
      >
        {label}
      </label>
      {children}
      {hint ? <p className="mt-1 text-xs text-ink-soft">{hint}</p> : null}
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────
   Card / SectionHeading
   ───────────────────────────────────────────────────────────── */
export function Card({
  className,
  hoverable = false,
  children,
}: {
  className?: string;
  hoverable?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "rounded-3xl border border-border bg-surface shadow-card",
        hoverable && "transition-all hover:shadow-lift",
        className
      )}
    >
      {children}
    </div>
  );
}

export function SectionHeading({
  title,
  subtitle,
  id,
  aside,
}: {
  title: string;
  subtitle?: string;
  id?: string;
  aside?: ReactNode;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 id={id} className="text-h3 text-ink">
          {title}
        </h2>
        {subtitle ? <p className="mt-0.5 text-sm text-ink-soft">{subtitle}</p> : null}
      </div>
      {aside}
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────
   Avatar (initiales)
   ───────────────────────────────────────────────────────────── */
export function Avatar({
  name,
  size = "md",
  className,
}: {
  name: string;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  const initial = name.trim().charAt(0).toUpperCase() || "?";
  const dim = size === "lg" ? "size-12 text-base" : size === "sm" ? "size-8 text-xs" : "size-11 text-sm";
  return (
    <span
      aria-hidden
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full bg-sand font-bold text-primary",
        dim,
        className
      )}
    >
      {initial}
    </span>
  );
}

/* ─────────────────────────────────────────────────────────────
   StatCard — tuile métrique (KPI) réutilisable
   tones: neutral | success | muted | forest
   ───────────────────────────────────────────────────────────── */
export type StatTone = "neutral" | "success" | "muted" | "forest";

const STAT_LABEL: Record<StatTone, string> = {
  neutral: "text-ink-soft",
  success: "text-leaf-deep",
  muted: "text-ink-soft",
  forest: "text-white/75",
};

const STAT_VALUE: Record<StatTone, string> = {
  neutral: "text-ink",
  success: "text-leaf-deep",
  muted: "text-ink-soft",
  forest: "text-white",
};

const STAT_TILE: Record<StatTone, string> = {
  neutral: "bg-sand text-leaf",
  success: "bg-leaf-soft text-leaf-deep",
  muted: "bg-mist text-ink-soft",
  forest: "bg-white/15 text-white",
};

export function StatCard({
  label,
  value,
  unit,
  hint,
  icon: Icon,
  tone = "neutral",
  badge,
  className,
}: {
  label: string;
  value: ReactNode;
  unit?: string;
  hint?: ReactNode;
  icon?: LucideIcon;
  tone?: StatTone;
  badge?: ReactNode;
  className?: string;
}) {
  const dark = tone === "forest";
  return (
    <div
      className={cn(
        "flex flex-col justify-between rounded-3xl p-5",
        dark ? "bg-forest text-white shadow-lift" : "border border-border bg-surface shadow-card transition-all hover:shadow-lift",
        className
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <p className={cn("text-caption font-semibold uppercase tracking-wide", STAT_LABEL[tone])}>
          {label}
        </p>
        {badge}
        {Icon && !badge ? (
          <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-xl", STAT_TILE[tone])}>
            <Icon className="size-4" strokeWidth={2} />
          </span>
        ) : null}
      </div>
      <p className={cn("mt-3 text-3xl font-bold tabular-nums", STAT_VALUE[tone])}>
        {value}
        {unit ? <span className={cn("ml-1 text-base font-normal", dark ? "text-white/70" : "text-ink-soft")}>{unit}</span> : null}
      </p>
      {hint ? <p className={cn("mt-1 text-xs", dark ? "text-white/75" : "text-ink-soft")}>{hint}</p> : null}
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────
   EmptyState — état vide honnête
   ───────────────────────────────────────────────────────────── */
export function EmptyState({
  icon: Icon,
  title,
  hint,
  action,
  className,
}: {
  icon: LucideIcon;
  title: string;
  hint?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      role="status"
      className={cn(
        "flex flex-col items-center gap-3 rounded-3xl border border-dashed border-sand-strong bg-surface px-6 py-12 text-center",
        className
      )}
    >
      <span className="flex size-14 items-center justify-center rounded-2xl bg-sand text-primary">
        <Icon className="size-7" strokeWidth={1.8} />
      </span>
      <p className="text-body font-semibold text-ink">{title}</p>
      {hint ? <p className="max-w-md text-sm leading-6 text-ink-soft">{hint}</p> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────
   AuthDenied — accès refusé (persona incorrect)
   ───────────────────────────────────────────────────────────── */
export function AuthDenied({ title, hint }: { title: string; hint?: string }) {
  return (
    <main className="mx-auto w-full max-w-[720px] px-4 py-16 sm:px-8">
      <EmptyState
        icon={Lock}
        title={title}
        hint={
          hint ??
          "Votre compte n'a pas accès à l'espace gestionnaire de Sugu Express. Connectez-vous avec un compte gestionnaire de société de livraison."
        }
        action={
          <form action={signOut}>
            <Button type="submit" variant="outline" size="sm" className="gap-1.5">
              <LogOut className="size-4" />
              Changer de compte
            </Button>
          </form>
        }
      />
    </main>
  );
}

/* ─────────────────────────────────────────────────────────────
   PersonaBar — identité + rôle + déconnexion (en-tête)
   ───────────────────────────────────────────────────────────── */
export function PersonaBar({ name, roleLabel }: { name: string; roleLabel: string }) {
  return (
    <div className="flex items-center gap-2.5">
      <div className="hidden items-center gap-2 sm:flex">
        <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-white/15 text-leaf-bright">
          <User className="size-3.5" />
        </span>
        <div className="truncate text-caption font-medium text-white/80">
          <span className="font-semibold text-white">{name}</span>
          <span className="ml-1.5 rounded-md bg-white/15 px-1.5 py-0.5 text-[11px] font-semibold text-leaf-bright">
            {roleLabel}
          </span>
        </div>
      </div>
      <form action={signOut}>
        <button
          type="submit"
          title="Se déconnecter"
          className="flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-caption font-semibold text-white/80 shadow-xs transition-colors hover:bg-white/20 hover:text-white"
        >
          <LogOut className="size-3.5" />
          <span className="hidden min-[480px]:inline">Déconnexion</span>
        </button>
      </form>
    </div>
  );
}
