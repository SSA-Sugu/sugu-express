"use client";

/**
 * components/support/disputes-board.tsx
 * Tableau des litiges du Support : « À traiter » (file) et « Historique »
 * (résolus), avec filtres (à décider / non pris en charge / mes dossiers) et
 * recherche. Dev principal et admins voient exactement les mêmes dossiers.
 */
import { useMemo, useState } from "react";
import { CheckCircle2, Inbox, Search } from "lucide-react";
import { EmptyState, Input } from "@/components/ui";
import DisputeCard from "@/components/support/dispute-card";
import { INCIDENT_TYPE_LABELS } from "@/lib/sugu/employee/types";
import { RESOLUTION_KIND_LABELS, type SupportIncident } from "@/lib/sugu/support/types";
import { cn } from "@/lib/utils";

type Tab = "open" | "history";
type OpenFilter = "all" | "decision" | "unclaimed" | "mine";

const PAGE_SIZE = 20;

function matches(incident: SupportIncident, query: string): boolean {
  if (!query) return true;
  const haystack = [
    incident.orderRef,
    incident.companyName,
    incident.courierName,
    incident.merchantName,
    incident.recipientName,
    INCIDENT_TYPE_LABELS[incident.incidentType],
    incident.claimedByName,
    incident.resolutionNote,
    incident.resolutionKind ? RESOLUTION_KIND_LABELS[incident.resolutionKind] : null,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return haystack.includes(query);
}

function needsDecision(incident: SupportIncident): boolean {
  return incident.awaitingOtpDecision || incident.awaitingMerchantConfirm;
}

export default function DisputesBoard({
  open,
  resolved,
  currentUserId,
  isOwner,
  canReleasePayment,
}: {
  open: SupportIncident[];
  resolved: SupportIncident[];
  currentUserId: string;
  isOwner: boolean;
  canReleasePayment: boolean;
}) {
  const [tab, setTab] = useState<Tab>("open");
  const [filter, setFilter] = useState<OpenFilter>("all");
  const [search, setSearch] = useState("");
  const [visible, setVisible] = useState(PAGE_SIZE);

  const query = search.trim().toLowerCase();

  const counts = useMemo(
    () => ({
      all: open.length,
      decision: open.filter(needsDecision).length,
      unclaimed: open.filter((i) => !i.claimedById).length,
      mine: open.filter((i) => i.claimedById === currentUserId).length,
    }),
    [open, currentUserId]
  );

  const openList = useMemo(() => {
    const filtered = open.filter((incident) => {
      if (filter === "decision" && !needsDecision(incident)) return false;
      if (filter === "unclaimed" && incident.claimedById) return false;
      if (filter === "mine" && incident.claimedById !== currentUserId) return false;
      return matches(incident, query);
    });
    // Décisions en attente d'abord, puis les plus récents.
    return [...filtered].sort((a, b) => {
      const da = needsDecision(a) ? 0 : 1;
      const db = needsDecision(b) ? 0 : 1;
      if (da !== db) return da - db;
      return b.createdAt.localeCompare(a.createdAt);
    });
  }, [open, filter, query, currentUserId]);

  const historyList = useMemo(
    () =>
      resolved
        .filter((incident) => matches(incident, query))
        .sort((a, b) => (b.resolvedAt ?? "").localeCompare(a.resolvedAt ?? "")),
    [resolved, query]
  );

  const list = tab === "open" ? openList : historyList;
  const shown = list.slice(0, visible);

  function changeTab(next: Tab): void {
    setTab(next);
    setVisible(PAGE_SIZE);
  }

  const FILTERS: { value: OpenFilter; label: string }[] = [
    { value: "all", label: "Tous" },
    { value: "decision", label: "À décider" },
    { value: "unclaimed", label: "Non pris en charge" },
    { value: "mine", label: "Mes dossiers" },
  ];

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="Litiges" className="flex items-center gap-1 rounded-full bg-sand p-1">
          {(
            [
              { value: "open", label: "À traiter", count: open.length },
              { value: "history", label: "Historique", count: resolved.length },
            ] as const
          ).map((item) => (
            <button
              key={item.value}
              type="button"
              role="tab"
              aria-selected={tab === item.value}
              onClick={() => changeTab(item.value)}
              className={cn(
                "flex min-h-9 items-center gap-2 rounded-full px-4 text-sm font-semibold transition-all",
                tab === item.value ? "bg-surface text-ink shadow-card" : "text-ink-soft hover:text-ink"
              )}
            >
              {item.label}
              <span className="rounded-full bg-mist px-2 py-0.5 text-caption tabular-nums">{item.count}</span>
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-soft" />
          <Input
            size="sm"
            aria-label="Rechercher un litige"
            placeholder="Commande, société, coursier, marchand…"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setVisible(PAGE_SIZE);
            }}
            className="pl-10"
          />
        </div>
      </div>

      {tab === "open" ? (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrer les litiges à traiter">
          {FILTERS.map((item) => (
            <button
              key={item.value}
              type="button"
              aria-pressed={filter === item.value}
              onClick={() => {
                setFilter(item.value);
                setVisible(PAGE_SIZE);
              }}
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
      ) : null}

      {list.length === 0 ? (
        tab === "open" ? (
          <EmptyState
            icon={CheckCircle2}
            title={open.length === 0 ? "Aucun litige à traiter" : "Aucun litige ne correspond"}
            hint={
              open.length === 0
                ? "Les signalements des coursiers (OTP épuisé, retour marchand, client injoignable…) apparaissent ici dès leur création."
                : "Modifiez le filtre ou la recherche pour voir d'autres dossiers."
            }
          />
        ) : (
          <EmptyState
            icon={Inbox}
            title={resolved.length === 0 ? "Aucune résolution enregistrée" : "Aucun résultat"}
            hint={
              resolved.length === 0
                ? "Chaque litige résolu reste consultable ici avec son motif, son auteur et sa chronologie."
                : "Aucun litige résolu ne correspond à la recherche."
            }
          />
        )
      ) : (
        <div className="grid gap-3">
          {shown.map((incident) => (
            <DisputeCard
              key={incident.id}
              incident={incident}
              currentUserId={currentUserId}
              isOwner={isOwner}
              canReleasePayment={canReleasePayment}
              defaultOpen={tab === "open" && needsDecision(incident) && open.length <= 3}
            />
          ))}
          {list.length > shown.length ? (
            <button
              type="button"
              onClick={() => setVisible((value) => value + PAGE_SIZE)}
              className="mx-auto min-h-10 rounded-full border border-border bg-surface px-5 text-sm font-semibold text-ink transition-all hover:bg-sand active:scale-[0.97]"
            >
              Afficher plus ({list.length - shown.length})
            </button>
          ) : null}
        </div>
      )}
    </div>
  );
}
