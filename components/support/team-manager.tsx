"use client";

/**
 * components/support/team-manager.tsx
 * Équipe Support (dev principal uniquement) :
 *   · numéro WhatsApp Business UNIQUE du support ;
 *   · admins : ils traitent les litiges et lisent l'historique, mais ne peuvent
 *     ni ajouter / approuver / supprimer une société, ni gérer l'équipe.
 */
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Crown,
  KeyRound,
  Loader2,
  MessageCircle,
  Plus,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserX,
  X,
} from "lucide-react";
import { Badge, Button, Card, Field, Input } from "@/components/ui";
import CredentialsCard from "@/components/support/credentials-card";
import WhatsAppLink from "@/components/support/whatsapp-link";
import {
  addSupportAdmin,
  removeSupportAdmin,
  resetSupportAdminPassword,
  setSupportAdminActive,
  updateSupportWhatsapp,
} from "@/lib/sugu/support/actions";
import { formatPhoneDisplay } from "@/lib/sugu/support/whatsapp";
import { formatDate } from "@/lib/sugu/format";
import { cn } from "@/lib/utils";
import type { IssuedCredentials, SupportMember } from "@/lib/sugu/support/types";

type Feedback = { text: string; type: "success" | "error" } | null;

function errorText(error: string): string {
  return error === "forbidden" ? "Action réservée au dev principal, ou session expirée." : error;
}

export default function TeamManager({
  members,
  currentUserId,
  whatsappNumber,
}: {
  members: SupportMember[];
  currentUserId: string;
  whatsappNumber: string | null;
}) {
  const router = useRouter();
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [credentials, setCredentials] = useState<{ title: string; data: IssuedCredentials } | null>(null);
  const [adding, setAdding] = useState(false);

  return (
    <div className="grid gap-8">
      <WhatsappSettings initial={whatsappNumber} onFeedback={setFeedback} />

      {feedback ? (
        <div
          role="alert"
          className={cn(
            "flex items-center gap-2 rounded-2xl border p-3.5 text-sm font-medium",
            feedback.type === "error"
              ? "border-destructive/20 bg-destructive/10 text-destructive"
              : "border-emerald-200 bg-emerald-50 text-emerald-800"
          )}
        >
          <AlertCircle className="size-4 shrink-0" />
          <span>{feedback.text}</span>
        </div>
      ) : null}

      <section aria-labelledby="team-title" className="grid gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="team-title" className="text-h3 text-ink">
              Équipe du support
            </h2>
            <p className="mt-0.5 text-sm text-ink-soft">
              Les admins voient et traitent tous les litiges et consultent l&apos;historique. Ils ne gèrent ni les
              sociétés, ni l&apos;équipe.
            </p>
          </div>
          <Button type="button" variant="forest" onClick={() => setAdding((value) => !value)} className="gap-2">
            {adding ? <X className="size-4" /> : <Plus className="size-4" />}
            {adding ? "Annuler" : "Ajouter un admin"}
          </Button>
        </div>

        {adding ? (
          <AddAdminForm
            onCancel={() => setAdding(false)}
            onCreated={(data) => {
              setAdding(false);
              setFeedback(null);
              setCredentials({ title: "Admin ajouté — remettez les accès", data });
              router.refresh();
            }}
          />
        ) : null}

        {credentials ? (
          <CredentialsCard
            key={credentials.data.password}
            credentials={credentials.data}
            title={credentials.title}
            onClose={() => setCredentials(null)}
          />
        ) : null}

        <div className="grid gap-3">
          {members.map((member) => (
            <MemberRow
              key={member.id}
              member={member}
              isSelf={member.id === currentUserId}
              onFeedback={setFeedback}
              onCredentials={(title, data) => setCredentials({ title, data })}
            />
          ))}
        </div>
      </section>
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────
   Numéro WhatsApp Business du support
   ───────────────────────────────────────────────────────────── */
function WhatsappSettings({
  initial,
  onFeedback,
}: {
  initial: string | null;
  onFeedback: (feedback: Feedback) => void;
}) {
  const router = useRouter();
  const [value, setValue] = useState(initial ?? "");
  const [pending, startTransition] = useTransition();

  function save(event: React.FormEvent): void {
    event.preventDefault();
    onFeedback(null);
    startTransition(async () => {
      const result = await updateSupportWhatsapp(value);
      if (!result.ok) {
        onFeedback({ text: errorText(result.error), type: "error" });
        return;
      }
      onFeedback({ text: "Numéro WhatsApp du support enregistré.", type: "success" });
      router.refresh();
    });
  }

  return (
    <Card className="grid gap-4 p-5 sm:p-6">
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-leaf-soft text-leaf-deep">
          <MessageCircle className="size-5" />
        </span>
        <div>
          <h2 className="text-h3 text-ink">WhatsApp Business du support</h2>
          <p className="mt-0.5 text-sm text-ink-soft">
            Un seul numéro pour tout le support. Il est proposé aux gestionnaires et aux coursiers pour vous joindre,
            et c&apos;est depuis lui (application WhatsApp Business) que vous écrivez aux sociétés, coursiers,
            marchands et clients.
          </p>
        </div>
      </div>
      <form onSubmit={save} className="grid gap-3 sm:grid-cols-[minmax(0,20rem)_auto] sm:items-end">
        <Field label="Numéro (format international)" htmlFor="support-whatsapp" hint="Ex. : +226 70 12 34 56. Laissez vide pour retirer le numéro.">
          <Input
            id="support-whatsapp"
            type="tel"
            inputMode="tel"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            placeholder="+226 70 12 34 56"
          />
        </Field>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" variant="forest" disabled={pending} className="gap-2">
            {pending ? <Loader2 className="size-4 animate-spin" /> : <ShieldCheck className="size-4" />}
            Enregistrer
          </Button>
          {initial ? <WhatsAppLink phone={initial}>Tester le lien</WhatsAppLink> : null}
        </div>
      </form>
    </Card>
  );
}

/* ─────────────────────────────────────────────────────────────
   Ajout d'un admin
   ───────────────────────────────────────────────────────────── */
function AddAdminForm({
  onCancel,
  onCreated,
}: {
  onCancel: () => void;
  onCreated: (credentials: IssuedCredentials) => void;
}) {
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(event: React.FormEvent): void {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await addSupportAdmin({ displayName, email, phone });
      if (!result.ok) {
        setError(errorText(result.error));
        return;
      }
      onCreated(result.credentials);
    });
  }

  return (
    <Card className="p-5 sm:p-6">
      <form onSubmit={submit} className="grid gap-4">
        <div>
          <h3 className="text-h3 text-ink">Nouvel admin support</h3>
          <p className="mt-0.5 text-sm text-ink-soft">
            Peut voir et traiter les litiges et lire l&apos;historique. Ne peut ni ajouter, ni approuver, ni supprimer
            une société.
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Nom" htmlFor="admin-name">
            <Input id="admin-name" required value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="Ex. : Issa Traoré" />
          </Field>
          <Field label="Email de connexion" htmlFor="admin-email">
            <Input id="admin-email" required type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="admin@sugu.com" />
          </Field>
          <Field label="WhatsApp (optionnel)" htmlFor="admin-phone">
            <Input id="admin-phone" type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="70 12 34 56" />
          </Field>
        </div>
        {error ? (
          <p role="alert" className="rounded-xl border border-destructive/25 bg-destructive/10 px-4 py-3 text-xs font-semibold text-destructive">
            {error}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="forest" disabled={pending} className="gap-2">
            {pending ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
            {pending ? "Création…" : "Créer l'admin"}
          </Button>
          <Button type="button" variant="ghost" disabled={pending} onClick={onCancel}>
            Annuler
          </Button>
        </div>
      </form>
    </Card>
  );
}

/* ─────────────────────────────────────────────────────────────
   Ligne membre
   ───────────────────────────────────────────────────────────── */
function MemberRow({
  member,
  isSelf,
  onFeedback,
  onCredentials,
}: {
  member: SupportMember;
  isSelf: boolean;
  onFeedback: (feedback: Feedback) => void;
  onCredentials: (title: string, data: IssuedCredentials) => void;
}) {
  const router = useRouter();
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [pending, startTransition] = useTransition();
  const isOwner = member.role === "owner";

  function run(task: () => Promise<{ ok: true } | { ok: false; error: string }>, success: string): void {
    onFeedback(null);
    startTransition(async () => {
      const result = await task();
      if (!result.ok) {
        onFeedback({ text: errorText(result.error), type: "error" });
        return;
      }
      onFeedback({ text: success, type: "success" });
      setConfirmRemove(false);
      router.refresh();
    });
  }

  function onReset(): void {
    onFeedback(null);
    startTransition(async () => {
      const result = await resetSupportAdminPassword(member.id);
      if (!result.ok) {
        onFeedback({ text: errorText(result.error), type: "error" });
        return;
      }
      onCredentials("Mot de passe réinitialisé — remettez les accès", result.credentials);
    });
  }

  return (
    <Card className={cn("grid gap-3 p-5", !member.active && "opacity-75")}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-ink">
            {member.displayName}
            {isOwner ? (
              <Badge variant="forest" className="gap-1">
                <Crown className="size-3" />
                Dev principal
              </Badge>
            ) : (
              <Badge variant="accent">Admin support</Badge>
            )}
            {isSelf ? <Badge variant="outline">Vous</Badge> : null}
            {!member.active ? <Badge variant="destructive">Désactivé</Badge> : null}
          </p>
          <p className="mt-1 text-caption text-ink-soft">
            {member.email ?? "Email non renseigné"}
            {member.phone ? ` · ${formatPhoneDisplay(member.phone)}` : ""}
            {member.createdAt ? ` · depuis le ${formatDate(member.createdAt)}` : ""}
          </p>
        </div>
        {!isOwner ? <WhatsAppLink phone={member.phone} /> : null}
      </div>

      {!isOwner ? (
        confirmRemove ? (
          <div className="grid gap-3 rounded-2xl border border-destructive/20 bg-destructive/5 p-4">
            <p className="text-caption font-semibold text-destructive">
              Supprimer définitivement l&apos;accès de {member.displayName} ? Ses dossiers en cours retournent dans la
              file ; l&apos;historique de ses décisions reste lisible dans le journal.
            </p>
            <div className="flex gap-2">
              <Button size="sm" variant="destructive" disabled={pending} onClick={() => run(() => removeSupportAdmin(member.id), `${member.displayName} supprimé.`)} className="gap-1.5">
                {pending ? <Loader2 className="size-4 animate-spin" /> : <Trash2 className="size-4" />}
                Supprimer l&apos;admin
              </Button>
              <Button size="sm" variant="ghost" disabled={pending} onClick={() => setConfirmRemove(false)}>
                Annuler
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={pending}
              onClick={() =>
                run(
                  () => setSupportAdminActive(member.id, !member.active),
                  member.active ? `${member.displayName} désactivé.` : `${member.displayName} réactivé.`
                )
              }
              className="gap-1.5"
            >
              {member.active ? <UserX className="size-4" /> : <UserCheck className="size-4" />}
              {member.active ? "Désactiver" : "Réactiver"}
            </Button>
            <Button size="sm" variant="outline" disabled={pending} onClick={onReset} className="gap-1.5">
              <KeyRound className="size-4" />
              Mot de passe
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={pending}
              onClick={() => setConfirmRemove(true)}
              className="gap-1.5 text-destructive hover:bg-destructive/10"
            >
              <Trash2 className="size-4" />
              Supprimer
            </Button>
          </div>
        )
      ) : null}
    </Card>
  );
}
