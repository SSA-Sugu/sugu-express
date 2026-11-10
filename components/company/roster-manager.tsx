"use client";

/**
 * components/company/roster-manager.tsx
 * Gestion de flotte : compteurs, filtres, liste des coursiers (statut +
 * activation/désactivation) et formulaire d'ajout d'un équipier.
 * Les libellés de statut sont textuels (indépendants de la couleur).
 */
import { useState } from "react";
import { Loader2, Motorbike, Phone, Plus, Trash2, UserCheck, UserX, Users, X } from "lucide-react";
import { Badge, Button, Input } from "@/components/ui";
import { addFleetMember, deleteFleetMember, toggleFleetActive } from "@/lib/sugu/manager/actions";
import type { FleetMember } from "@/lib/sugu/manager/types";
import { vehicleLabel } from "@/lib/sugu/format";

// Le vélo n'est pas un véhicule supporté (migration 007) : le parc est moto,
// la voiture reste représentable mais n'est pas proposée ici. Il n'y a donc
// plus de filtre « Vélos ».
type Filter = "all" | "available" | "busy" | "moto" | "inactive";

export default function RosterManager({ initialFleet }: { initialFleet: FleetMember[] }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const total = initialFleet.length;
  const availableCount = initialFleet.filter((e) => e.active && e.available).length;
  const busyCount = initialFleet.filter((e) => e.active && !e.available).length;
  const inactiveCount = initialFleet.filter((e) => !e.active).length;
  const motoCount = initialFleet.filter((e) => e.vehicle_type === "moto").length;

  const filtered = initialFleet.filter((e) => {
    if (search.trim()) {
      const q = search.toLowerCase();
      if (!e.name.toLowerCase().includes(q) && !e.phone.toLowerCase().includes(q)) return false;
    }
    if (filter === "available") return e.active && e.available;
    if (filter === "busy") return e.active && !e.available;
    if (filter === "inactive") return !e.active;
    if (filter === "moto") return e.vehicle_type === "moto";
    return true;
  });

  async function handleAdd(event: React.FormEvent) {
    event.preventDefault();
    setAdding(true);
    setError(null);
    // Véhicule figé à la moto : le parc est moto, la voiture n'est pas
    // proposée (le modèle la supporte, cf. VehicleType). Le vélo n'existe pas.
    const res = await addFleetMember({ name, phone, vehicle: "moto" });
    setAdding(false);
    if (!res.ok) {
      setError(res.error || "Veuillez vérifier les informations (nom et téléphone requis).");
      return;
    }
    setName("");
    setPhone("");
    window.location.reload();
  }

  async function handleToggleActive(employeeId: string, currentActive: boolean) {
    await toggleFleetActive(employeeId, !currentActive);
    window.location.reload();
  }

  async function handleDelete(employeeId: string) {
    setDeletingId(employeeId);
    setDeleteError(null);
    const result = await deleteFleetMember(employeeId);
    setDeletingId(null);
    if (!result.ok) {
      setConfirmDeleteId(null);
      setDeleteError(result.error || "Suppression impossible.");
      return;
    }
    window.location.reload();
  }

  const tabs: Array<{ id: Filter; label: string }> = [
    { id: "all", label: `Tous (${total})` },
    { id: "available", label: `Disponibles (${availableCount})` },
    { id: "busy", label: `En mission (${busyCount})` },
    { id: "moto", label: `Motos (${motoCount})` },
    { id: "inactive", label: `Inactifs (${inactiveCount})` },
  ];

  return (
    <div className="flex flex-col gap-8">
      {/* Compteurs de flotte */}
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4" aria-label="Statistiques de la flotte">
        <div className="rounded-2xl border border-border bg-surface p-4 shadow-card">
          <p className="text-caption font-semibold uppercase text-ink-soft">Total équipiers</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-ink">{total}</p>
          <p className="mt-0.5 text-xs text-ink-soft">
            {motoCount} en moto
          </p>
        </div>
        <div className="rounded-2xl border border-border bg-surface p-4 shadow-card">
          <p className="text-caption font-semibold uppercase text-emerald-700">Disponibles</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-emerald-700">{availableCount}</p>
          <p className="mt-0.5 text-xs text-ink-soft">Prêts pour attribution</p>
        </div>
        <div className="rounded-2xl border border-border bg-surface p-4 shadow-card">
          <p className="text-caption font-semibold uppercase text-forest">En mission</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-forest">{busyCount}</p>
          <p className="mt-0.5 text-xs text-ink-soft">Courses en cours</p>
        </div>
        <div className="rounded-2xl border border-border bg-surface p-4 shadow-card">
          <p className="text-caption font-semibold uppercase text-ink-soft">Inactifs</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-ink-soft">{inactiveCount}</p>
          <p className="mt-0.5 text-xs text-ink-soft">Non attribuables</p>
        </div>
      </section>

      {/* Filtres + recherche + liste */}
      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="no-scrollbar flex flex-wrap items-center gap-1.5">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                aria-pressed={filter === tab.id}
                className={`rounded-full px-3 py-1.5 text-caption font-semibold transition-colors ${
                  filter === tab.id
                    ? "bg-forest text-white shadow-xs"
                    : "bg-mist text-ink-soft hover:text-forest"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="w-full sm:w-64">
            <Input
              type="search"
              size="sm"
              placeholder="Rechercher un coursier…"
              aria-label="Rechercher un coursier"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
        </div>

        {deleteError ? (
          <p
            role="alert"
            className="rounded-xl border border-destructive/25 bg-destructive/10 px-4 py-3 text-xs font-semibold text-destructive"
          >
            {deleteError}
          </p>
        ) : null}

        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-3xl border border-dashed border-sand-strong bg-surface px-6 py-12 text-center">
            <Users className="size-10 text-ink-soft/60" />
            <p className="mt-3 text-sm font-semibold text-ink">Aucun équipier correspondant</p>
            <p className="mt-1 text-xs text-ink-soft">
              Modifiez vos filtres ou ajoutez un nouveau coursier ci-dessous.
            </p>
          </div>
        ) : (
          <ul className="flex flex-col gap-2.5">
            {filtered.map((e) => (
              <li
                key={e.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface p-4 shadow-card transition-all hover:shadow-lift"
              >
                <div className="flex min-w-0 items-center gap-3.5">
                  <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-sand text-sm font-bold text-primary">
                    {e.name.trim().charAt(0).toUpperCase() || "?"}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-ink">{e.name}</p>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-ink-soft">
                      {e.phone ? (
                        <span className="flex items-center gap-1 tabular-nums">
                          <Phone className="size-3 text-primary" />
                          {e.phone}
                        </span>
                      ) : null}
                      <span className="flex items-center gap-1">
                        <Motorbike className="size-3 text-primary" />
                        {vehicleLabel(e.vehicle_type)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <Badge variant={e.active ? (e.available ? "success" : "warning") : "secondary"}>
                    {e.active ? (e.available ? "Disponible" : "En mission") : "Inactif"}
                  </Badge>

                  {confirmDeleteId === e.id ? (
                    <>
                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        disabled={deletingId === e.id}
                        onClick={() => handleDelete(e.id)}
                        aria-label={`Confirmer la suppression de ${e.name}`}
                      >
                        {deletingId === e.id ? (
                          <Loader2 className="size-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="size-3.5" />
                        )}
                        Confirmer
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={deletingId === e.id}
                        onClick={() => setConfirmDeleteId(null)}
                      >
                        <X className="size-3.5" />
                        Annuler
                      </Button>
                    </>
                  ) : (
                    <>
                      <Button
                        type="button"
                        variant={e.active ? "outline" : "secondary"}
                        size="sm"
                        onClick={() => handleToggleActive(e.id, e.active)}
                        aria-label={e.active ? `Désactiver ${e.name}` : `Activer ${e.name}`}
                      >
                        {e.active ? (
                          <>
                            <UserX className="size-3.5 text-destructive" />
                            <span className="text-destructive">Désactiver</span>
                          </>
                        ) : (
                          <>
                            <UserCheck className="size-3.5 text-emerald-700" />
                            <span className="text-emerald-700">Activer</span>
                          </>
                        )}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setDeleteError(null);
                          setConfirmDeleteId(e.id);
                        }}
                        aria-label={`Supprimer ${e.name}`}
                        title="Supprimer ce coursier"
                      >
                        <Trash2 className="size-3.5 text-destructive" />
                      </Button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Formulaire d'ajout */}
      <section className="rounded-3xl border border-border bg-surface p-6 shadow-card">
        <div className="mb-4">
          <h2 className="text-h3 text-ink">Ajouter un coursier</h2>
          <p className="text-sm text-ink-soft">
            Enregistrez un nouveau membre d&apos;équipage dans votre flotte pour la prise en charge
            des livraisons.
          </p>
        </div>

        {error ? <p className="mb-3 text-xs font-medium text-destructive">{error}</p> : null}

        <form onSubmit={handleAdd} className="flex flex-col gap-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="fleet-name"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-soft"
              >
                Nom complet
              </label>
              <Input
                id="fleet-name"
                name="name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="ex : Boukary Ouédraogo"
              />
            </div>

            <div>
              <label
                htmlFor="fleet-phone"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-ink-soft"
              >
                Numéro de téléphone
              </label>
              <Input
                id="fleet-phone"
                name="phone"
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="ex : +226 70 00 00 00"
              />
            </div>
          </div>

          {/* Véhicule : le parc est moto. Aucun sélecteur — le vélo n'existe
              pas et la voiture reste optionnelle, non exposée pour l'instant. */}
          <p className="flex items-center gap-1.5 text-xs text-ink-soft">
            <Motorbike className="size-3.5 text-primary" />
            Véhicule&nbsp;: <span className="font-semibold text-ink">Moto</span>
            <span className="text-ink-soft">(standard de la flotte)</span>
          </p>

          <div className="flex justify-end pt-2">
            <Button type="submit" disabled={adding} className="gap-1.5">
              <Plus className="size-4" />
              {adding ? "Enregistrement…" : "Ajouter à l'équipe"}
            </Button>
          </div>
        </form>
      </section>
    </div>
  );
}
