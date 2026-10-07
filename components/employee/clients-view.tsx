"use client";

/**
 * components/employee/clients-view.tsx
 * Annuaire des clients (destinataires) du coursier, limité à SON contexte de
 * livraison — jamais l'ensemble des clients de la plateforme. Recherche par
 * nom ou référence de livraison, pastille « Mission active », et fiche
 * détail contextuelle. Confidentialité (appliquée côté serveur) : le
 * téléphone et l'action d'appel n'existent que pour une mission encore
 * attribuée ; la fiche n'affiche donc le contact que dans ce cas.
 *
 * Contact = APPEL UNIQUEMENT : le coursier n'échange dans l'application qu'avec
 * le marchand (migration 007). Le destinataire se joint par téléphone.
 */
import { useMemo, useState } from "react";
import { MapPin, Phone, Search, UserRound } from "lucide-react";
import type { ClientContact } from "@/lib/sugu/employee/types";
import { formatDate } from "@/lib/sugu/format";
import { Avatar, Badge, EmptyState, Input } from "@/components/ui";
import Sheet from "@/components/employee/sheet";

const STATUS_LABELS: Record<string, string> = {
  assigned: "En cours",
  delivered: "Livrée",
  closed: "Clôturée",
};

export default function ClientsView({ clients }: { clients: ClientContact[] }) {
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<ClientContact | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return clients;
    return clients.filter(
      (c) =>
        c.displayName.toLowerCase().includes(q) ||
        (c.lastOrderRef ?? "").toLowerCase().includes(q)
    );
  }, [clients, query]);

  return (
    <div className="grid w-full min-w-0 gap-4 overflow-x-clip">
      <div className="relative">
        <Search aria-hidden className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-ink-soft" />
        <Input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Rechercher un client, une référence…"
          aria-label="Rechercher un client"
          className="pl-11"
        />
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={UserRound}
          title={query ? "Aucun résultat" : "Aucun client pour le moment"}
          hint={
            query
              ? "Essayez un autre nom ou une autre référence de livraison."
              : "Vos clients apparaîtront ici dès votre première livraison attribuée."
          }
        />
      ) : (
        <ul className="grid w-full min-w-0 grid-cols-1 gap-2.5">
          {filtered.map((client) => (
            <li key={client.key} className="min-w-0">
              <button
                type="button"
                onClick={() => setSelected(client)}
                className="flex w-full min-w-0 items-center gap-2 overflow-hidden rounded-2xl border border-border bg-surface px-3 py-3 text-left shadow-card transition-all hover:shadow-lift active:scale-[0.99] sm:gap-3 sm:px-4"
              >
                <Avatar name={client.displayName} size="md" />
                <div className="min-w-0 flex-1">
                  <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm font-semibold text-ink">
                    <span className="min-w-0 flex-1 truncate">{client.displayName}</span>
                    {client.active ? <Badge variant="success" className="max-w-[40vw] truncate">Mission active</Badge> : null}
                  </p>
                  <p className="mt-0.5 truncate text-caption text-ink-soft">
                    {client.merchantName ? `${client.merchantName} · ` : ""}
                    {client.deliveryCount} livraison{client.deliveryCount > 1 ? "s" : ""}
                    {client.lastAt ? ` · ${formatDate(client.lastAt)}` : ""}
                  </p>
                </div>
                {client.lastStatus && !(client.active && client.lastStatus === "assigned") ? (
                  <Badge variant={client.lastStatus === "assigned" ? "accent" : "secondary"} className="max-w-[30vw] truncate sm:max-w-none">
                    {STATUS_LABELS[client.lastStatus] ?? client.lastStatus}
                  </Badge>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      )}

      <Sheet open={selected !== null} onClose={() => setSelected(null)} title={selected?.displayName ?? "Client"}>
        {selected ? (
          <div className="grid gap-4">
            <div className="grid gap-2.5">
              <p className="flex items-center justify-between text-sm">
                <span className="text-ink-soft">Dernière livraison</span>
                <span className="font-semibold text-ink">{selected.lastOrderRef ?? "—"}</span>
              </p>
              {selected.merchantName ? (
                <p className="flex items-center justify-between text-sm">
                  <span className="text-ink-soft">Point de retrait</span>
                  <span className="flex items-center gap-1 font-semibold text-ink">
                    <MapPin className="size-3.5 text-ink-soft" />
                    {selected.merchantName}
                  </span>
                </p>
              ) : null}
              <p className="flex items-center justify-between text-sm">
                <span className="text-ink-soft">Livraisons avec vous</span>
                <span className="font-semibold text-ink">{selected.deliveryCount}</span>
              </p>
            </div>

            {/* Contact : uniquement si une mission est encore attribuée pour
                ce client (le téléphone n'est alors fourni par le serveur que
                dans ce cas). APPEL UNIQUEMENT : le coursier n'échange dans
                l'app qu'avec le marchand (migration 007) — le destinataire se
                contacte par téléphone. Sinon, message d'information sobre. */}
            {selected.active && selected.phone ? (
              <div className="grid gap-2.5">
                <a
                  href={`tel:${selected.phone.replace(/\s+/g, "")}`}
                  className="flex min-h-12 items-center justify-center gap-2 rounded-full bg-forest px-5 text-sm font-semibold text-white shadow-card transition-all hover:bg-forest-deep active:scale-[0.97]"
                >
                  <Phone className="size-4" />
                  Appeler {selected.displayName.split(" ")[0]}
                </a>
                <p className="text-center text-caption text-ink-soft">
                  Le client se contacte par téléphone&nbsp;: les messages dans l&apos;application
                  sont réservés au marchand.
                </p>
              </div>
            ) : (
              <p className="rounded-2xl bg-mist px-4 py-3 text-center text-caption text-ink-soft">
                Les coordonnées du client ne sont visibles que pendant une mission qui vous est attribuée.
              </p>
            )}
          </div>
        ) : null}
      </Sheet>
    </div>
  );
}
