"use client";

/**
 * components/company/settings-forms.tsx
 * Formulaires self-service des Paramètres : coordonnées du gestionnaire,
 * informations de la société et changement de mot de passe.
 *
 * Les formulaires sont non contrôlés (sauf le couple nouveau mot de passe /
 * confirmation, qui doit signaler l'écart avant l'envoi). Toutes les règles
 * métier restent côté serveur : ces composants ne font que guider la saisie.
 */
import { useActionState, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, KeyRound, Save } from "lucide-react";
import {
  changeManagerPassword,
  updateCompanyInfo,
  updateManagerProfile,
} from "@/lib/sugu/manager/actions";
import { Button, Field, Input } from "@/components/ui";
import { cn } from "@/lib/utils";
import { formatPhoneDisplay } from "@/lib/sugu/support/whatsapp";

type SettingsState =
  | { ok: true; message: string }
  | { ok: false; error: string }
  | null;

function Feedback({ state }: { state: SettingsState }) {
  if (!state) return null;

  return (
    <div
      role={state.ok ? "status" : "alert"}
      className={cn(
        "flex items-start gap-2 rounded-2xl border px-4 py-3 text-sm font-medium",
        state.ok
          ? "border-leaf/30 bg-leaf-soft text-leaf-deep"
          : "border-destructive/20 bg-destructive/10 text-destructive"
      )}
    >
      {state.ok ? (
        <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden />
      ) : (
        <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
      )}
      <span>{state.ok ? state.message : state.error}</span>
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────
   Profil du gestionnaire
   ───────────────────────────────────────────────────────────── */
export function ProfileForm({
  initialName,
  initialPhone,
  initialEmail,
}: {
  initialName: string | null;
  initialPhone: string | null;
  initialEmail: string | null;
}) {
  const [state, action, pending] = useActionState(updateManagerProfile, null);

  return (
    <form action={action} className="flex flex-col gap-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Field
            label="Nom complet"
            htmlFor="manager-name"
            hint="Le nom que le support et vos interlocuteurs voient."
          >
            <Input
              id="manager-name"
              name="fullName"
              defaultValue={initialName ?? ""}
              placeholder="Ex. Awa Traoré"
              required
              minLength={2}
              maxLength={80}
              autoComplete="name"
            />
          </Field>
        </div>

        <Field
          label="Téléphone"
          htmlFor="manager-phone"
          hint="Format local accepté : 70 12 34 56."
        >
          <Input
            id="manager-phone"
            name="phone"
            type="tel"
            inputMode="tel"
            defaultValue={initialPhone ? formatPhoneDisplay(initialPhone) : ""}
            placeholder="70 12 34 56"
            autoComplete="tel"
          />
        </Field>

        <Field
          label="Email de contact"
          htmlFor="manager-email"
          hint="Pour vous joindre — ce n'est pas votre identifiant de connexion."
        >
          <Input
            id="manager-email"
            name="email"
            type="email"
            defaultValue={initialEmail ?? ""}
            placeholder="vous@exemple.com"
            maxLength={120}
            autoComplete="email"
          />
        </Field>
      </div>

      <Feedback state={state} />

      <div className="flex justify-end">
        <Button type="submit" disabled={pending} className="w-full gap-1.5 sm:w-auto">
          <Save className="size-4" />
          {pending ? "Enregistrement…" : "Enregistrer le profil"}
        </Button>
      </div>
    </form>
  );
}

/* ─────────────────────────────────────────────────────────────
   Informations de la société
   ───────────────────────────────────────────────────────────── */
export function CompanyForm({
  initialName,
  initialContact,
}: {
  initialName: string;
  initialContact: string | null;
}) {
  const [state, action, pending] = useActionState(updateCompanyInfo, null);

  return (
    <form action={action} className="flex flex-col gap-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Field
            label="Nom de la société"
            htmlFor="company-name"
            hint="Affiché dans votre espace et utilisé par le support Sugu."
          >
            <Input
              id="company-name"
              name="companyName"
              defaultValue={initialName}
              placeholder="Ex. Ouaga Express"
              required
              minLength={2}
              maxLength={80}
              autoComplete="organization"
            />
          </Field>
        </div>

        <Field
          label="Téléphone de la société"
          htmlFor="company-contact"
          hint="Numéro de contact utilisé par le support."
        >
          <Input
            id="company-contact"
            name="companyContact"
            type="tel"
            inputMode="tel"
            defaultValue={initialContact ? formatPhoneDisplay(initialContact) : ""}
            placeholder="70 12 34 56"
            autoComplete="tel"
          />
        </Field>
      </div>

      <Feedback state={state} />

      <div className="flex justify-end">
        <Button type="submit" disabled={pending} className="w-full gap-1.5 sm:w-auto">
          <Save className="size-4" />
          {pending ? "Enregistrement…" : "Enregistrer les informations"}
        </Button>
      </div>
    </form>
  );
}

/* ─────────────────────────────────────────────────────────────
   Mot de passe
   ───────────────────────────────────────────────────────────── */
export function PasswordForm() {
  const formRef = useRef<HTMLFormElement>(null);
  const [next, setNext] = useState("");
  const [confirmation, setConfirmation] = useState("");

  const [state, action, pending] = useActionState(
    async (prev: SettingsState, formData: FormData) => {
      const result = await changeManagerPassword(prev, formData);
      // Un mot de passe réussi ne doit pas rester affiché dans le formulaire.
      if (result?.ok) {
        formRef.current?.reset();
        setNext("");
        setConfirmation("");
      }
      return result;
    },
    null
  );

  const mismatch = confirmation.length > 0 && next !== confirmation;

  return (
    <form ref={formRef} action={action} className="flex flex-col gap-5">
      <Field
        label="Mot de passe actuel"
        htmlFor="current-password"
        hint="Vérifié avant tout changement."
      >
        <Input
          id="current-password"
          name="currentPassword"
          type="password"
          required
          autoComplete="current-password"
          placeholder="••••••••"
        />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Nouveau mot de passe"
          htmlFor="new-password"
          hint="8 caractères minimum."
        >
          <Input
            id="new-password"
            name="newPassword"
            type="password"
            required
            minLength={8}
            autoComplete="new-password"
            placeholder="••••••••"
            value={next}
            onChange={(event) => setNext(event.target.value)}
          />
        </Field>

        <Field label="Confirmer le mot de passe" htmlFor="confirm-password">
          <Input
            id="confirm-password"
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
      </div>

      {mismatch ? (
        <p
          role="alert"
          className="rounded-2xl border border-destructive/20 bg-destructive/10 px-4 py-3 text-sm font-medium text-destructive"
        >
          Les deux mots de passe ne correspondent pas.
        </p>
      ) : null}

      <Feedback state={state} />

      <div className="flex justify-end">
        <Button
          type="submit"
          disabled={pending || mismatch}
          className="w-full gap-1.5 sm:w-auto"
        >
          <KeyRound className="size-4" />
          {pending ? "Modification…" : "Changer le mot de passe"}
        </Button>
      </div>
    </form>
  );
}
