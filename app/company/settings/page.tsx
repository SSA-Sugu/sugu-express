import type { CompanyStatus } from "@/lib/supabase/types";
import { Banknote, Lock } from "lucide-react";
import {
  AuthDenied,
  Avatar,
  Badge,
  Card,
  EmptyState,
  SectionHeading,
} from "@/components/ui";
import ReconciliationView from "@/components/company/reconciliation-view";
import SettingsSectionNav from "@/components/company/settings-section-nav";
import { CompanyForm, PasswordForm, ProfileForm } from "@/components/company/settings-forms";
import { requireCompanyManager } from "@/lib/sugu/manager/guard";
import { getManagerSettings, getReconciliations } from "@/lib/sugu/manager/queries";
import { formatXof } from "@/lib/sugu/format";

export const metadata = { title: "Paramètres" };

/** Libellés et tons du statut d'approbation de la société (W-01). */
const COMPANY_STATUS: Record<
  CompanyStatus,
  { label: string; variant: "success" | "warning" | "destructive" }
> = {
  approved: { label: "Approuvée", variant: "success" },
  pending: { label: "En attente", variant: "warning" },
  suspended: { label: "Suspendue", variant: "destructive" },
};

/**
 * app/company/settings/page.tsx
 * Paramètres du gestionnaire : profil, société, sécurité et rapprochement des
 * espèces (W-07, FR-14, BR-14).
 *
 * Le rapprochement conserve exactement ses composants et sa logique ; il est
 * désormais la dernière section de cet onglet, et l'ancienne route
 * `/company/reconciliations` y redirige.
 */
export default async function SettingsPage() {
  const auth = await requireCompanyManager();
  if (!auth.ok) return <AuthDenied title="Paramètres" />;

  const [settings, rows] = await Promise.all([
    getManagerSettings(auth.companyId, auth.userId),
    getReconciliations(auth.companyId),
  ]);

  const due = rows.filter((row) => row.status === "due");
  const discrepancies = rows.filter((row) => row.status === "discrepancy");
  const totalDue = due.reduce((sum, row) => sum + row.expectedAmount, 0);
  const status = COMPANY_STATUS[settings.status];
  const managerName = settings.managerName?.trim() || null;

  return (
    <main className="mx-auto w-full max-w-[1280px] px-4 py-8 sm:px-8">
      <header className="mb-8 max-w-2xl animate-fade-up">
        <p className="text-caption font-semibold uppercase tracking-wide text-primary">
          Configuration
        </p>
        <h1 className="mt-1 text-h1 text-ink">Paramètres</h1>
        <p className="mt-1 text-sm text-ink-soft">
          Votre profil, les informations de votre société et le rapprochement des espèces,
          au même endroit.
        </p>
      </header>

      <div className="lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] lg:items-start lg:gap-10">
        <SettingsSectionNav />

        <div className="min-w-0 space-y-9">
          {/* ── Profil ─────────────────────────────────────────── */}
          <section
            id="profil"
            aria-labelledby="profil-title"
            className="scroll-mt-32 lg:scroll-mt-24"
          >
            <SectionHeading
              id="profil-title"
              title="Profil du gestionnaire"
              subtitle="Les coordonnées que le support utilise pour vous joindre."
            />
            <Card className="overflow-hidden">
              <div className="flex items-center gap-4 border-b border-border bg-mist/70 px-5 py-5 sm:px-6">
                <Avatar name={managerName ?? settings.companyName} size="lg" />
                <div className="min-w-0">
                  <p className="truncate text-base font-semibold text-ink">
                    {managerName ?? "Gestionnaire"}
                  </p>
                  <p className="truncate text-sm text-ink-soft">
                    Gestionnaire · {settings.companyName}
                  </p>
                </div>
              </div>
              <div className="p-5 sm:p-6">
                <ProfileForm
                  initialName={settings.managerName}
                  initialPhone={settings.managerPhone}
                  initialEmail={settings.managerEmail}
                />
              </div>
            </Card>
          </section>

          {/* ── Société ────────────────────────────────────────── */}
          <section
            id="societe"
            aria-labelledby="societe-title"
            className="scroll-mt-32 lg:scroll-mt-24"
          >
            <SectionHeading
              id="societe-title"
              title="Société"
              subtitle="Le nom et le contact visibles dans Sugu Express."
            />
            <Card className="p-5 sm:p-6">
              <CompanyForm
                initialName={settings.companyName}
                initialContact={settings.companyContact}
              />

              <dl className="mt-6 border-t border-border pt-1">
                <div className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <dt className="text-sm text-ink-soft">Statut du compte</dt>
                  <dd>
                    <Badge variant={status.variant}>{status.label}</Badge>
                  </dd>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border py-3">
                  <dt className="text-sm text-ink-soft">Zones de couverture</dt>
                  <dd className="text-sm font-medium text-ink">
                    {settings.zoneCount} {settings.zoneCount > 1 ? "zones" : "zone"}
                  </dd>
                </div>
              </dl>
              <p className="text-xs text-ink-soft">
                Le statut et les zones sont gérés par le support Sugu.
              </p>
            </Card>
          </section>

          {/* ── Sécurité ───────────────────────────────────────── */}
          <section
            id="securite"
            aria-labelledby="securite-title"
            className="scroll-mt-32 lg:scroll-mt-24"
          >
            <SectionHeading
              id="securite-title"
              title="Sécurité"
              subtitle="Votre identifiant de connexion et votre mot de passe."
            />
            <Card className="p-5 sm:p-6">
              <div className="flex flex-col gap-1.5 border-b border-border pb-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-ink">
                    Identifiant de connexion
                  </span>
                  <Badge variant="secondary">Lecture seule</Badge>
                </div>
                <div className="flex min-w-0 items-center gap-2">
                  <Lock className="size-4 shrink-0 text-ink-soft" aria-hidden />
                  <span className="min-w-0 break-all text-sm text-ink">
                    {settings.loginEmail ?? "—"}
                  </span>
                </div>
                <p className="text-xs text-ink-soft">
                  Compte partagé avec Biolink. Contactez le support Sugu pour changer
                  d&apos;adresse de connexion.
                </p>
              </div>

              <div className="pt-5">
                <h3 className="text-sm font-semibold text-ink">Changer le mot de passe</h3>
                <p className="mt-0.5 text-xs text-ink-soft">
                  Choisissez un mot de passe unique, jamais utilisé ailleurs.
                </p>
                <div className="mt-4">
                  <PasswordForm />
                </div>
              </div>
            </Card>
          </section>

          {/* ── Rapprochement (composants existants) ───────────── */}
          <section
            id="rapprochement"
            aria-labelledby="rapprochement-title"
            className="scroll-mt-32 lg:scroll-mt-24"
          >
            <SectionHeading
              id="rapprochement-title"
              title="Rapprochement des espèces"
              subtitle="Chaque livraison encaissée en espèces crée une ligne à rapprocher. Saisissez le montant réellement remis par le coursier : tout écart exige un motif."
            />

            <section
              aria-label="Indicateurs de rapprochement"
              className="mb-5 grid grid-cols-1 gap-4 sm:grid-cols-3"
            >
              <div className="rounded-3xl border border-border bg-surface p-5 shadow-card">
                <p className="text-caption font-semibold uppercase tracking-wide text-ink-soft">
                  Lignes à rapprocher
                </p>
                <p className="mt-2 text-3xl font-bold tabular-nums text-ink">{due.length}</p>
              </div>
              <div className="rounded-3xl bg-forest p-5 text-white shadow-lift">
                <p className="text-caption font-semibold uppercase tracking-wide text-white/75">
                  Montant attendu
                </p>
                <p className="mt-2 text-3xl font-bold tabular-nums">{formatXof(totalDue)}</p>
              </div>
              <div className="rounded-3xl border border-border bg-surface p-5 shadow-card">
                <p className="text-caption font-semibold uppercase tracking-wide text-ink-soft">
                  Écarts signalés
                </p>
                <p className="mt-2 text-3xl font-bold tabular-nums text-destructive">
                  {discrepancies.length}
                </p>
              </div>
            </section>

            {rows.length === 0 ? (
              <EmptyState
                icon={Banknote}
                title="Aucune ligne à rapprocher"
                hint="Dès qu'un coursier confirme une livraison encaissée en espèces, le montant attendu apparaît ici."
              />
            ) : (
              <ReconciliationView rows={rows} />
            )}
          </section>
        </div>
      </div>
    </main>
  );
}
