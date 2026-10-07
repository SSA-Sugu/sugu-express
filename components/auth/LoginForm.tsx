/**
 * components/auth/LoginForm.tsx
 * Formulaire de connexion Sugu Express — l'utilisateur choisit son espace
 * (Gestionnaire ou Coursier) puis saisit ses identifiants Biolink unifiés.
 * Le choix d'espace est vérifié côté serveur contre le rôle réel du compte
 * (`lib/auth/actions.ts`) ; l'autorisation finale reste appliquée par le garde
 * de chaque espace (/company, /employee).
 */
"use client";

import { useState, useActionState } from "react";
import { Building2, LogIn, Motorbike } from "lucide-react";
import { signIn } from "@/lib/auth/actions";
import { Button, Field, Input } from "@/components/ui";
import { cn } from "@/lib/utils";

const initial = { error: "" };

const PERSONAS = [
  {
    value: "company",
    label: "Gestionnaire",
    icon: Building2,
    hint: "Tableau de bord de votre société de livraison.",
  },
  {
    value: "employee",
    label: "Coursier",
    icon: Motorbike,
    hint: "Espace livreur : missions, clients et messages.",
  },
] as const;

type PersonaValue = (typeof PERSONAS)[number]["value"];

export default function LoginForm() {
  const [persona, setPersona] = useState<PersonaValue>("company");
  const [state, formAction, pending] = useActionState(
    async (_prev: { error: string }, formData: FormData) => {
      const result = await signIn(formData);
      return result ?? { error: "" };
    },
    initial
  );

  const active = PERSONAS.find((p) => p.value === persona) ?? PERSONAS[0];

  return (
    <form action={formAction} className="space-y-4">
      {/* Choix de l'espace (persona) — transmis au serveur via un champ caché */}
      <fieldset className="space-y-2">
        <legend className="mb-1 text-caption font-semibold uppercase tracking-wider text-ink-soft">
          Je me connecte comme
        </legend>
        <div role="group" aria-label="Choix de l'espace" className="grid grid-cols-2 gap-2">
          {PERSONAS.map(({ value, label, icon: Icon }) => {
            const selected = persona === value;
            return (
              <button
                key={value}
                type="button"
                aria-pressed={selected}
                onClick={() => setPersona(value)}
                className={cn(
                  "flex min-h-16 flex-col items-center justify-center gap-1.5 rounded-2xl border px-3 text-caption font-semibold transition-all active:scale-[0.98]",
                  selected
                    ? "border-forest bg-forest text-white shadow-card"
                    : "border-border bg-surface text-ink-soft hover:bg-sand"
                )}
              >
                <Icon className="size-5" />
                {label}
              </button>
            );
          })}
        </div>
        <p className="text-xs text-ink-soft">{active.hint}</p>
      </fieldset>

      <input type="hidden" name="persona" value={persona} />

      <Field label="Adresse email" htmlFor="email">
        <Input
          id="email"
          type="email"
          name="email"
          required
          autoComplete="email"
          placeholder={persona === "employee" ? "vous@coursier.com" : "vous@societe.com"}
        />
      </Field>
      <Field label="Mot de passe" htmlFor="password">
        <Input
          id="password"
          type="password"
          name="password"
          required
          autoComplete="current-password"
          placeholder="••••••••"
        />
      </Field>

      {state?.error ? (
        <p
          role="alert"
          className="rounded-xl border border-destructive/25 bg-destructive/10 px-4 py-3 text-xs font-semibold text-destructive"
        >
          {state.error}
        </p>
      ) : null}

      <Button type="submit" disabled={pending} className="mt-2 w-full py-3.5">
        <LogIn className="size-4" />
        {pending ? "Connexion en cours…" : "Se connecter"}
      </Button>

      <p className="mt-4 text-center text-[11px] leading-relaxed text-ink-soft">
        Compte unifié Biolink &amp; Sugu Express. Connectez-vous avec vos identifiants existants.
      </p>
    </form>
  );
}
