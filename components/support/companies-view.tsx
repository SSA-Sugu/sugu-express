"use client";

/**
 * components/support/companies-view.tsx
 * Supervision des sociétés de livraison par le Support (W-01, FR-02).
 * Seule une société `approved` couverte par des zones reçoit des offres de
 * dispatch : approuver ou suspendre ici change directement l'éligibilité.
 */
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Ban, BadgeCheck, Loader2, MapPinned, Users } from "lucide-react";
import { Badge, Button, Card } from "@/components/ui";
import { setCompanyStatus } from "@/lib/sugu/support/actions";
import type { SupportCompany } from "@/lib/sugu/support/types";

const STATUS_META: Record<
  SupportCompany["status"],
  { label: string; variant: "success" | "warning" | "destructive" }
> = {
  approved: { label: "Approuvée", variant: "success" },
  pending: { label: "En attente", variant: "warning" },
  suspended: { label: "Suspendue", variant: "destructive" },
};

export default function CompaniesView({ companies }: { companies: SupportCompany[] }) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; type: "success" | "error" } | null>(null);
  const [pending, startTransition] = useTransition();

  function change(company: SupportCompany, status: SupportCompany["status"]): void {
    setMessage(null);
    setBusyId(company.id);
    startTransition(async () => {
      const result = await setCompanyStatus(company.id, status);
      setBusyId(null);
      if (!result.ok) {
        setMessage({
          text: result.error === "forbidden" ? "Session expirée — reconnectez-vous." : result.error,
          type: "error",
        });
        return;
      }
      setMessage({ text: `Statut de ${company.name} mis à jour.`, type: "success" });
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-4">
      {message ? (
        <div
          role="alert"
          className={`flex items-center gap-2 rounded-2xl border p-3.5 text-sm font-medium ${
            message.type === "error"
              ? "border-destructive/20 bg-destructive/10 text-destructive"
              : "border-emerald-200 bg-emerald-50 text-emerald-800"
          }`}
        >
          <AlertCircle className="size-4 shrink-0" />
          <span>{message.text}</span>
        </div>
      ) : null}

      {companies.map((company) => {
        const isBusy = busyId === company.id || pending;
        const meta = STATUS_META[company.status];
        const eligible = company.status === "approved" && company.zoneCount > 0;

        return (
          <Card key={company.id} className="flex flex-wrap items-center justify-between gap-4 p-5">
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-ink">
                {company.name}
                <Badge variant={meta.variant}>{meta.label}</Badge>
                {!eligible ? <Badge variant="secondary">Non éligible aux offres</Badge> : null}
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
                <span>{company.contact ?? "Contact non renseigné"}</span>
              </p>
            </div>

            <div className="flex shrink-0 flex-wrap gap-2">
              {company.status !== "approved" ? (
                <Button
                  size="sm"
                  variant="forest"
                  disabled={isBusy}
                  onClick={() => change(company, "approved")}
                  className="gap-1.5"
                >
                  {isBusy ? <Loader2 className="size-4 animate-spin" /> : <BadgeCheck className="size-4" />}
                  Approuver
                </Button>
              ) : null}
              {company.status !== "suspended" ? (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={isBusy}
                  onClick={() => change(company, "suspended")}
                  className="gap-1.5 text-destructive hover:bg-destructive/10"
                >
                  <Ban className="size-4" />
                  Suspendre
                </Button>
              ) : null}
            </div>
          </Card>
        );
      })}
    </div>
  );
}
