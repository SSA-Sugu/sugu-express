"use client";

/**
 * components/auth/SetPasswordForm.tsx
 * Formulaire de première connexion d'un gestionnaire : le mot de passe
 * temporaire remis par le Support doit être remplacé par un mot de passe
 * personnel avant l'accès au dashboard.
 */
import { useActionState, useState } from "react";
import { KeyRound } from "lucide-react";
import { setInitialPassword } from "@/lib/auth/actions";
import { Button, Field, Input } from "@/components/ui";

const initial = { error: "" };

export default function SetPasswordForm({ email }: { email: string }) {
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");

  const [state, formAction, pending] = useActionState(
    async (_prev: { error: string }, formData: FormData) => {
      const result = await setInitialPassword(formData);
      return result ?? { error: "" };
    },
    initial
  );

  const mismatch = confirmation.length > 0 && password !== confirmation;

  return (
    <form action={formAction} className="mt-6 space-y-4">
      <div className="rounded-2xl border border-border bg-sand/60 px-3.5 py-3">
        <p className="text-xs font-semibold uppercase tracking-wider text-ink-soft">Compte</p>
        <p className="mt-0.5 truncate text-sm font-semibold text-ink">{email}</p>
      </div>

      <Field label="Nouveau mot de passe" htmlFor="password" hint="8 caractères minimum.">
        <Input
          id="password"
          name="password"
          type="password"
          required
          minLength={8}
          autoComplete="new-password"
          placeholder="••••••••"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
      </Field>

      <Field label="Confirmer le mot de passe" htmlFor="confirmation">
        <Input
          id="confirmation"
          name="confirmation"
          type="password"
          required
          minLength={8}
          autoComplete="new-password"
          placeholder="••••••••"
          aria-invalid={mismatch || undefined}
          value={confirmation}
          onChange={(event) => setConfirmation(event.target.value)}
        />
      </Field>

      {mismatch ? (
        <p
          role="alert"
          className="rounded-xl border border-destructive/25 bg-destructive/10 px-4 py-3 text-xs font-semibold text-destructive"
        >
          Les deux mots de passe ne correspondent pas.
        </p>
      ) : null}

      {state?.error ? (
        <p
          role="alert"
          className="rounded-xl border border-destructive/25 bg-destructive/10 px-4 py-3 text-xs font-semibold text-destructive"
        >
          {state.error}
        </p>
      ) : null}

      <Button
        type="submit"
        disabled={pending || mismatch}
        className="mt-2 w-full py-3.5"
      >
        <KeyRound className="size-4" />
        {pending ? "Enregistrement…" : "Créer mon mot de passe"}
      </Button>
    </form>
  );
}
