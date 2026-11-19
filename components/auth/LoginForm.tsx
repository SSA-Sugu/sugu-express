/**
 * components/auth/LoginForm.tsx
 * Formulaire de connexion Sugu Express — l'utilisateur choisit son espace
 * (Gestionnaire ou Coursier) puis saisit ses identifiants. L'accès Support est
 * volontairement discret : il s'ouvre depuis le pied de page de /login.
 * Sugu Express est une app interne : AUCUNE inscription. Les comptes sont créés
 * par le Support (sociétés, admins) ou par le gestionnaire (coursiers).
 * Le choix d'espace est vérifié côté serveur contre le rôle réel du compte
 * (`lib/auth/actions.ts`) avec déconnexion en cas de mismatch ; l'autorisation
 * finale reste appliquée par le garde de chaque espace
 * (/company, /employee, /org).
 */
"use client";

import { useState, useActionState } from "react";
import { Building2, Headset, LogIn, Motorbike } from "lucide-react";
import { signIn } from "@/lib/auth/actions";
import { Button, Field, Input } from "@/components/ui";
import { cn } from "@/lib/utils";

const initial = { error: "" };

const PERSONAS = [
  {
    value: "company",
    label: "Gestionnaire",
    icon: Building2,
    hint: "Tableau de bord de votre société de livraison. Compte créé par Sugu.",
  },
  {
    value: "employee",
    label: "Coursier",
    icon: Motorbike,
    hint: "Missions, clients et messages. Compte créé par votre gestionnaire.",
  },
] as const;

type PersonaValue = (typeof PERSONAS)[number]["value"] | "org";

export default function LoginForm({
  initialPersona = "company",
}: {
  initialPersona?: PersonaValue;
}) {
  const [persona, setPersona] = useState<PersonaValue>(initialPersona);
  const [state, formAction, pending] = useActionState(
    async (_prev: { error: string }, formData: FormData) => {
      const result = await signIn(formData);
      return result ?? { error: "" };
    },
    initial
  );

  const supportMode = persona === "org";
  const active = PERSONAS.find((p) => p.value === persona) ?? PERSONAS[0];

  return (
    <form action={formAction} className="space-y-4">
      {supportMode ? (
        <div className="flex items-start gap-2.5 rounded-2xl border border-border bg-sand/60 px-3.5 py-3">
          <Headset className="mt-0.5 size-4 shrink-0 text-primary" />
          <div>
            <p className="text-xs font-semibold text-ink">Espace Support</p>
            <p className="mt-0.5 text-[11px] leading-relaxed text-ink-soft">
              Connexion réservée aux comptes Sugu Operations. Utilisez les identifiants qui vous ont été remis.
            </p>
          </div>
        </div>
      ) : (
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
                    "flex min-h-16 flex-col items-center justify-center gap-1.5 rounded-2xl border px-2 text-caption font-semibold transition-all active:scale-[0.98]",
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
      )}

      <input type="hidden" name="persona" value={persona} />

      <Field
        label={persona === "employee" ? "Téléphone ou adresse email" : "Adresse email"}
        htmlFor="identifier"
      >
        <Input
          id="identifier"
          type={persona === "employee" ? "text" : "email"}
          name={persona === "employee" ? "identifier" : "email"}
          required
          autoComplete={persona === "employee" ? "username" : "email"}
          placeholder={
            persona === "employee"
              ? "+226 70 00 00 00"
              : persona === "org"
                ? "vous@sugu-support.com"
                : "vous@societe.com"
          }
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
    </form>
  );
}
