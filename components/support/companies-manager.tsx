"use client";

/**
 * components/support/companies-manager.tsx
 * Gestion des sociétés partenaires par le DEV PRINCIPAL (W-01, FR-02).
 * Sugu Express est une app interne : il n'y a PAS d'inscription — le dev crée
 * la société et le compte de son gestionnaire, remet les identifiants une seule
 * fois (copie ou WhatsApp), puis approuve / suspend / modifie / supprime.
 *
 * Supprimer : définitif si la société n'a aucun historique, sinon ARCHIVAGE
 * (connexions bloquées, historique de livraisons et d'offres conservé).
 */
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Archive,
  Ban,
  BadgeCheck,
  Building2,
  Inbox,
  KeyRound,
  Loader2,
  MapPinned,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Truck,
  Users,
  X,
} from "lucide-react";
import { Badge, Button, Card, EmptyState, Field, Input } from "@/components/ui";
import CredentialsCard from "@/components/support/credentials-card";
import WhatsAppLink from "@/components/support/whatsapp-link";
import {
  createCompany,
  deleteCompany,
  purgeCompany,
  resetCompanyPassword,
  restoreCompany,
  setCompanyStatus,
  updateCompany,
} from "@/lib/sugu/support/actions";
import { contactSupportMessage, formatPhoneDisplay } from "@/lib/sugu/support/whatsapp";
import { formatDate } from "@/lib/sugu/format";
import { cn } from "@/lib/utils";
import type { IssuedCredentials, SupportCompany } from "@/lib/sugu/support/types";

type Feedback = { text: string; type: "success" | "error" } | null;
type Filter = "all" | "approved" | "pending" | "suspended" | "archived";

const STATUS_META: Record<
  SupportCompany["status"],
  { label: string; variant: "success" | "warning" | "destructive" }
> = {
  approved: { label: "Approuvée", variant: "success" },
  pending: { label: "En attente", variant: "warning" },
  suspended: { label: "Suspendue", variant: "destructive" },
};

function FeedbackBanner({ feedback }: { feedback: Feedback }) {
  if (!feedback) return null;
  return (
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
  );
}

function errorText(error: string): string {
  return error === "forbidden" ? "Action réservée au dev principal, ou session expirée." : error;
}

export default function CompaniesManager({ companies }: { companies: SupportCompany[] }) {
  const router = useRouter();
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [credentials, setCredentials] = useState<{ title: string; data: IssuedCredentials } | null>(null);
  const [creating, setCreating] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");

  const counts = useMemo(
    () => ({
      all: companies.filter((c) => !c.archivedAt).length,
      approved: companies.filter((c) => !c.archivedAt && c.status === "approved").length,
      pending: companies.filter((c) => !c.archivedAt && c.status === "pending").length,
      suspended: companies.filter((c) => !c.archivedAt && c.status === "suspended").length,
      archived: companies.filter((c) => c.archivedAt).length,
    }),
    [companies]
  );

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return companies.filter((c) => {
      if (filter === "archived") {
        if (!c.archivedAt) return false;
      } else {
        if (c.archivedAt) return false;
        if (filter !== "all" && c.status !== filter) return false;
      }
      if (!q) return true;
      return [c.name, c.managerName, c.managerEmail, c.managerPhone].filter(Boolean).join(" ").toLowerCase().includes(q);
    });
  }, [companies, filter, search]);

  const FILTERS: { value: Filter; label: string }[] = [
    { value: "all", label: "Actives" },
    { value: "pending", label: "En attente" },
    { value: "approved", label: "Approuvées" },
    { value: "suspended", label: "Suspendues" },
    { value: "archived", label: "Archivées" },
  ];

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-soft" />
          <Input
            size="sm"
            aria-label="Rechercher une société"
            placeholder="Société, gestionnaire, email…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="pl-10"
          />
        </div>
        <Button type="button" variant="forest" onClick={() => setCreating((value) => !value)} className="gap-2">
          {creating ? <X className="size-4" /> : <Plus className="size-4" />}
          {creating ? "Annuler" : "Nouvelle société"}
        </Button>
      </div>

      {creating ? (
        <CreateCompanyForm
          onCancel={() => setCreating(false)}
          onCreated={(data) => {
            setCreating(false);
            setFeedback(null);
            setCredentials({ title: "Société créée — remettez les accès", data });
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

      <FeedbackBanner feedback={feedback} />

      <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrer les sociétés">
        {FILTERS.map((item) => (
          <button
            key={item.value}
            type="button"
            aria-pressed={filter === item.value}
            onClick={() => setFilter(item.value)}
            className={cn(
              "flex min-h-8 items-center gap-1.5 rounded-full border px-3.5 text-caption font-semibold transition-all active:scale-[0.97]",
              filter === item.value
                ? "border-forest bg-forest text-white"
                : "border-border bg-surface text-ink-soft hover:bg-sand"
            )}
          >
            {item.label}
            <span className="tabular-nums opacity-80">{counts[item.value]}</span>
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <EmptyState
          icon={Building2}
          title={companies.length === 0 ? "Aucune société enregistrée" : "Aucune société ne correspond"}
          hint={
            companies.length === 0
              ? "Il n'y a pas d'inscription : créez la première société avec « Nouvelle société » et remettez ses accès au gestionnaire."
              : "Modifiez le filtre ou la recherche."
          }
        />
      ) : (
        <div className="grid gap-3">
          {visible.map((company) => (
            <CompanyRow
              key={company.id}
              company={company}
              onFeedback={setFeedback}
              onCredentials={(title, data) => setCredentials({ title, data })}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────
   Formulaire de création (société + compte gestionnaire)
   ───────────────────────────────────────────────────────────── */
function CreateCompanyForm({
  onCancel,
  onCreated,
}: {
  onCancel: () => void;
  onCreated: (credentials: IssuedCredentials) => void;
}) {
  const [companyName, setCompanyName] = useState("");
  const [managerName, setManagerName] = useState("");
  const [managerPhone, setManagerPhone] = useState("");
  const [managerEmail, setManagerEmail] = useState("");
  const [approveNow, setApproveNow] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(event: React.FormEvent): void {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await createCompany({ companyName, managerName, managerPhone, managerEmail, approveNow });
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
          <h3 className="text-h3 text-ink">Nouvelle société partenaire</h3>
          <p className="mt-0.5 text-sm text-ink-soft">
            Crée la société, la zone Ouagadougou + Saaba et le compte du gestionnaire. Le gestionnaire ajoutera
            ensuite ses coursiers lui-même.
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nom de la société" htmlFor="company-name">
            <Input
              id="company-name"
              required
              maxLength={120}
              value={companyName}
              onChange={(event) => setCompanyName(event.target.value)}
              placeholder="Ex. : Faso Express Livraison"
            />
          </Field>
          <Field label="Nom du gestionnaire" htmlFor="manager-name">
            <Input
              id="manager-name"
              required
              value={managerName}
              onChange={(event) => setManagerName(event.target.value)}
              placeholder="Ex. : Awa Ouédraogo"
            />
          </Field>
          <Field label="WhatsApp du gestionnaire" htmlFor="manager-phone" hint="Les accès lui seront envoyés sur ce numéro.">
            <Input
              id="manager-phone"
              required
              type="tel"
              inputMode="tel"
              value={managerPhone}
              onChange={(event) => setManagerPhone(event.target.value)}
              placeholder="70 12 34 56"
            />
          </Field>
          <Field label="Email de connexion" htmlFor="manager-email" hint="Identifiant de connexion du gestionnaire.">
            <Input
              id="manager-email"
              required
              type="email"
              autoComplete="off"
              value={managerEmail}
              onChange={(event) => setManagerEmail(event.target.value)}
              placeholder="gestionnaire@societe.com"
            />
          </Field>
        </div>
        <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-border bg-mist/50 px-4 py-3">
          <input
            type="checkbox"
            checked={approveNow}
            onChange={(event) => setApproveNow(event.target.checked)}
            className="mt-0.5 size-4 accent-[var(--color-forest)]"
          />
          <span className="text-sm text-ink">
            <span className="font-semibold">Approuver immédiatement</span>
            <span className="block text-caption text-ink-soft">
              Décochée, la société reste « En attente » et ne reçoit aucune offre tant que vous ne l&apos;approuvez pas.
            </span>
          </span>
        </label>
        {error ? (
          <p
            role="alert"
            className="rounded-xl border border-destructive/25 bg-destructive/10 px-4 py-3 text-xs font-semibold text-destructive"
          >
            {error}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="forest" disabled={pending} className="gap-2">
            {pending ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
            {pending ? "Création…" : "Créer la société et le compte"}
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
   Ligne société : statut, coordonnées, actions
   ───────────────────────────────────────────────────────────── */
function CompanyRow({
  company,
  onFeedback,
  onCredentials,
}: {
  company: SupportCompany;
  onFeedback: (feedback: Feedback) => void;
  onCredentials: (title: string, data: IssuedCredentials) => void;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<"idle" | "edit" | "delete" | "purge">("idle");
  const [name, setName] = useState(company.name);
  const [manager, setManager] = useState(company.managerName ?? "");
  const [phone, setPhone] = useState(company.managerPhone ?? "");
  const [confirm, setConfirm] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const archived = Boolean(company.archivedAt);
  const meta = STATUS_META[company.status];
  const eligible = !archived && company.status === "approved" && company.zoneCount > 0;
  const hasHistory = company.deliveriesCount > 0 || company.offersCount > 0;
  const historyLabel = [
    company.deliveriesCount > 0 ? `${company.deliveriesCount} livraison(s)` : null,
    company.offersCount > 0 ? `${company.offersCount} offre(s)` : null,
  ]
    .filter(Boolean)
    .join(" et ");

  function run(
    task: () => Promise<{ ok: true } | { ok: false; error: string }>,
    success: string,
    after?: () => void
  ): void {
    onFeedback(null);
    setLocalError(null);
    startTransition(async () => {
      const result = await task();
      if (!result.ok) {
        const text = errorText(result.error);
        setLocalError(text);
        onFeedback({ text, type: "error" });
        return;
      }
      onFeedback({ text: success, type: "success" });
      after?.();
      router.refresh();
    });
  }

  function onReset(): void {
    onFeedback(null);
    startTransition(async () => {
      const result = await resetCompanyPassword(company.id);
      if (!result.ok) {
        onFeedback({ text: errorText(result.error), type: "error" });
        return;
      }
      onCredentials("Mot de passe réinitialisé — remettez les accès", result.credentials);
    });
  }

  function onDelete(): void {
    onFeedback(null);
    setLocalError(null);
    startTransition(async () => {
      const result = await deleteCompany(company.id, confirm);
      if (!result.ok) {
        setLocalError(errorText(result.error));
        return;
      }
      onFeedback({
        text:
          result.mode === "deleted"
            ? `« ${company.name} » supprimée définitivement.`
            : `« ${company.name} » archivée : historique conservé, connexions bloquées.`,
        type: "success",
      });
      setMode("idle");
      router.refresh();
    });
  }

  function onPurge(): void {
    onFeedback(null);
    setLocalError(null);
    startTransition(async () => {
      const result = await purgeCompany(company.id, confirm);
      if (!result.ok) {
        setLocalError(errorText(result.error));
        return;
      }
      onFeedback({
        text: `« ${company.name} » supprimée définitivement, historique compris.`,
        type: "success",
      });
      setMode("idle");
      router.refresh();
    });
  }

  return (
    <Card className={cn("grid gap-4 p-5", archived && "opacity-80")}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-ink">
            {company.name}
            {archived ? <Badge variant="secondary">Archivée</Badge> : <Badge variant={meta.variant}>{meta.label}</Badge>}
            {!archived && !eligible ? <Badge variant="secondary">Non éligible aux offres</Badge> : null}
          </p>
          <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-caption text-ink-soft">
            <span className="flex items-center gap-1.5">
              <MapPinned className="size-3.5" />
              {company.zoneCount} zone{company.zoneCount > 1 ? "s" : ""}
            </span>
            <span className="flex items-center gap-1.5">
              <Users className="size-3.5" />
              {company.courierCount} coursier{company.courierCount > 1 ? "s" : ""}
            </span>
            <span className="flex items-center gap-1.5">
              <Truck className="size-3.5" />
              {company.deliveredCount} livrée{company.deliveredCount > 1 ? "s" : ""} / {company.deliveriesCount}
            </span>
            <span className="flex items-center gap-1.5">
              <Inbox className="size-3.5" />
              {company.offersCount} offre{company.offersCount > 1 ? "s" : ""}
            </span>
            <span>Créée le {formatDate(company.createdAt)}</span>
          </p>
          <p className="mt-1 text-caption text-ink-soft">
            Gestionnaire : <span className="font-semibold text-ink">{company.managerName ?? "—"}</span>
            {company.managerPhone ? ` · ${formatPhoneDisplay(company.managerPhone)}` : ""}
            {company.managerEmail ? ` · ${company.managerEmail}` : ""}
          </p>
        </div>
        <WhatsAppLink phone={company.managerPhone} text={contactSupportMessage()}>
          Écrire au gestionnaire
        </WhatsAppLink>
      </div>

      {localError ? (
        <p role="alert" className="rounded-xl border border-destructive/25 bg-destructive/10 px-4 py-2.5 text-xs font-semibold text-destructive">
          {localError}
        </p>
      ) : null}

      {mode === "edit" ? (
        <form
          className="grid gap-3 rounded-2xl border border-border bg-mist/50 p-4"
          onSubmit={(event) => {
            event.preventDefault();
            run(
              () => updateCompany(company.id, { companyName: name, managerName: manager, managerPhone: phone }),
              "Coordonnées mises à jour.",
              () => setMode("idle")
            );
          }}
        >
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Société" htmlFor={`edit-name-${company.id}`}>
              <Input id={`edit-name-${company.id}`} size="sm" required value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field label="Gestionnaire" htmlFor={`edit-manager-${company.id}`}>
              <Input id={`edit-manager-${company.id}`} size="sm" required value={manager} onChange={(e) => setManager(e.target.value)} />
            </Field>
            <Field label="WhatsApp" htmlFor={`edit-phone-${company.id}`}>
              <Input id={`edit-phone-${company.id}`} size="sm" required type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </Field>
          </div>
          <div className="flex gap-2">
            <Button type="submit" size="sm" variant="forest" disabled={pending}>
              Enregistrer
            </Button>
            <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => setMode("idle")}>
              Annuler
            </Button>
          </div>
        </form>
      ) : null}

      {mode === "delete" ? (
        <div className="grid gap-3 rounded-2xl border border-destructive/20 bg-destructive/5 p-4">
          <p className="text-caption font-semibold text-destructive">
            {hasHistory
              ? `« ${company.name} » a ${historyLabel} : elle sera ARCHIVÉE (connexions du gestionnaire et des coursiers bloquées, historique conservé).`
              : `« ${company.name} » n'a aucun historique : elle sera SUPPRIMÉE définitivement, comptes de connexion compris.`}
          </p>
          <Input
            aria-label="Confirmer en saisissant le nom de la société"
            size="sm"
            placeholder={`Saisissez « ${company.name} » pour confirmer`}
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
          />
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              variant="destructive"
              disabled={pending || confirm.trim() !== company.name}
              onClick={onDelete}
              className="gap-1.5"
            >
              {pending ? <Loader2 className="size-4 animate-spin" /> : hasHistory ? <Archive className="size-4" /> : <Trash2 className="size-4" />}
              {hasHistory ? "Archiver la société" : "Supprimer définitivement"}
            </Button>
            <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => { setMode("idle"); setConfirm(""); setLocalError(null); }}>
              Annuler
            </Button>
          </div>
        </div>
      ) : null}

      {mode === "purge" ? (
        <div className="grid gap-3 rounded-2xl border border-destructive/30 bg-destructive/5 p-4">
          <p className="text-caption font-semibold text-destructive">
            Suppression définitive de « {company.name} » : la société, ses comptes et son
            historique ({historyLabel || "aucun"}) seront effacés. Les livraisons passées
            perdront leur lien avec la société. Cette action est irréversible.
          </p>
          <Input
            aria-label="Confirmer la suppression définitive en saisissant le nom"
            size="sm"
            placeholder={`Saisissez « ${company.name} » pour confirmer`}
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
          />
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              variant="destructive"
              disabled={pending || confirm.trim() !== company.name}
              onClick={onPurge}
              className="gap-1.5"
            >
              {pending ? <Loader2 className="size-4 animate-spin" /> : <Trash2 className="size-4" />}
              Supprimer définitivement
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={pending}
              onClick={() => { setMode("idle"); setConfirm(""); setLocalError(null); }}
            >
              Annuler
            </Button>
          </div>
        </div>
      ) : null}

      {mode === "idle" ? (
        <div className="flex flex-wrap gap-2">
          {archived ? (
            <>
              <Button
                size="sm"
                variant="forest"
                disabled={pending}
                onClick={() => run(() => restoreCompany(company.id), "Société restaurée (en attente d'approbation).")}
                className="gap-1.5"
              >
                {pending ? <Loader2 className="size-4 animate-spin" /> : <RotateCcw className="size-4" />}
                Restaurer
              </Button>
              <Button
                size="sm"
                variant="destructive"
                disabled={pending}
                onClick={() => { setConfirm(""); setLocalError(null); setMode("purge"); }}
                className="gap-1.5"
              >
                <Trash2 className="size-4" />
                Supprimer définitivement
              </Button>
            </>
          ) : (
            <>
              {company.status !== "approved" ? (
                <Button
                  size="sm"
                  variant="forest"
                  disabled={pending}
                  onClick={() => run(() => setCompanyStatus(company.id, "approved"), `« ${company.name} » approuvée.`)}
                  className="gap-1.5"
                >
                  {pending ? <Loader2 className="size-4 animate-spin" /> : <BadgeCheck className="size-4" />}
                  Approuver
                </Button>
              ) : null}
              {company.status !== "suspended" ? (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={pending}
                  onClick={() => run(() => setCompanyStatus(company.id, "suspended"), `« ${company.name} » suspendue.`)}
                  className="gap-1.5 text-destructive hover:bg-destructive/10"
                >
                  <Ban className="size-4" />
                  Suspendre
                </Button>
              ) : null}
              <Button size="sm" variant="outline" disabled={pending} onClick={() => setMode("edit")} className="gap-1.5">
                <Pencil className="size-4" />
                Modifier
              </Button>
              <Button size="sm" variant="outline" disabled={pending} onClick={onReset} className="gap-1.5">
                <KeyRound className="size-4" />
                Mot de passe
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={pending}
                onClick={() => setMode("delete")}
                className="gap-1.5 text-destructive hover:bg-destructive/10"
              >
                <Trash2 className="size-4" />
                Supprimer
              </Button>
            </>
          )}
        </div>
      ) : null}
    </Card>
  );
}
