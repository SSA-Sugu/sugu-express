"use client";

/**
 * components/company/clients-view.tsx
 * Vue clients volontairement sobre (V1) : les commerçants pour lesquels la
 * société effectue des livraisons — volume de courses, dernière livraison et
 * son état. Recherche + état vide. Ni CRM, ni portail client, ni messagerie.
 */
import { useState } from "react";
import { Clock, Phone, Search, Store } from "lucide-react";
import { Badge, Input } from "@/components/ui";
import { formatDate, formatTime } from "@/lib/sugu/format";
import type { DeliveryStatus, ManagerClient } from "@/lib/sugu/manager/types";
import { DELIVERY_STATUS_LABELS } from "@/types/sugu";

const STATUS_VARIANT: Record<
  DeliveryStatus,
  "success" | "accent" | "warning" | "secondary" | "destructive"
> = {
  requested: "secondary",
  pending_company_confirm: "warning",
  assigned: "accent",
  delivered: "success",
  closed: "success",
  /* Issues exceptionnelles du PRD (migration 005) : toujours en rouge. */
  no_capacity: "destructive",
  otp_pending_support: "destructive",
  returned: "destructive",
  cancelled: "secondary",
  incident: "destructive",
};

export default function ClientsView({ clients }: { clients: ManagerClient[] }) {
  const [search, setSearch] = useState("");

  const filtered = clients.filter((c) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return c.name.toLowerCase().includes(q) || (c.phone ?? "").toLowerCase().includes(q);
  });

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-ink-soft">
          <span className="font-semibold text-ink">{clients.length}</span> client
          {clients.length > 1 ? "s" : ""} associé{clients.length > 1 ? "s" : ""} à votre activité de
          livraison
        </p>
        <div className="relative w-full sm:w-72">
          <Search className="absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-soft" />
          <Input
            type="search"
            size="sm"
            className="pl-9"
            placeholder="Rechercher un client…"
            aria-label="Rechercher un client"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      {clients.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-3xl border border-dashed border-sand-strong bg-surface px-6 py-16 text-center">
          <Store className="size-12 text-ink-soft/50" />
          <p className="mt-3 text-sm font-bold text-ink">Aucun client pour le moment</p>
          <p className="mt-1 max-w-md text-xs text-ink-soft">
            Les commerçants pour lesquels vous effectuez des livraisons s&apos;afficheront ici dès
            la première course attribuée.
          </p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-3xl border border-dashed border-sand-strong bg-surface px-6 py-16 text-center">
          <Search className="size-12 text-ink-soft/50" />
          <p className="mt-3 text-sm font-bold text-ink">Aucun client trouvé</p>
          <p className="mt-1 text-xs text-ink-soft">
            Essayez un autre nom ou un autre numéro de téléphone.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((client) => (
            <div
              key={client.id}
              className="flex flex-col justify-between rounded-3xl border border-border bg-surface p-5 shadow-card transition-all hover:shadow-lift"
            >
              <div>
                <div className="flex items-start gap-3.5">
                  <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-sand text-base font-bold text-primary">
                    {client.name.charAt(0).toUpperCase()}
                  </span>
                  <div className="min-w-0 flex-1">
                    <h3 className="truncate text-base font-bold text-ink">{client.name}</h3>
                    {client.phone ? (
                      <p className="mt-0.5 flex items-center gap-1 text-xs tabular-nums text-ink-soft">
                        <Phone className="size-3 shrink-0 text-primary" />
                        {client.phone}
                      </p>
                    ) : null}
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-2 border-t border-border/60 pt-3 text-xs">
                  <div>
                    <span className="block text-caption text-ink-soft">Livraisons</span>
                    <span className="mt-0.5 block text-sm font-bold tabular-nums text-ink">
                      {client.deliveryCount}
                    </span>
                  </div>
                  <div>
                    <span className="block text-caption text-ink-soft">Dernier état</span>
                    <span className="mt-1 block">
                      {client.lastStatus ? (
                        <Badge variant={STATUS_VARIANT[client.lastStatus]}>
                          {DELIVERY_STATUS_LABELS[client.lastStatus]}
                        </Badge>
                      ) : (
                        <span className="text-caption text-ink-soft">—</span>
                      )}
                    </span>
                  </div>
                </div>
              </div>

              {client.lastDeliveryAt ? (
                <div className="mt-4 flex items-center gap-1.5 border-t border-border/40 pt-2.5 text-caption text-ink-soft">
                  <Clock className="size-3 shrink-0 text-primary" />
                  <span className="truncate">
                    Dernière course : {formatDate(client.lastDeliveryAt)} ·{" "}
                    {formatTime(client.lastDeliveryAt)}
                  </span>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
