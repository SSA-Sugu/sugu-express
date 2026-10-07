import type { ReactNode } from "react";
import type { Metadata } from "next";
import { AuthDenied } from "@/components/ui";
import EmployeeTabBar from "@/components/employee/tab-bar";
import OfflineBanner from "@/components/employee/offline-banner";
import SyncManager from "@/components/employee/sync-manager";
import ServiceWorkerRegister from "@/components/employee/sw-register";
import { requireEmployee } from "@/lib/sugu/employee/guard";

/**
 * app/employee/layout.tsx
 * Coquille de la PWA « Espace livreur » : cadre mobile centré (max 430px,
 * repli desktop sobre), barre de navigation inférieure à 4 destinations,
 * indicateur hors-ligne, gestionnaire de synchronisation et enregistrement
 * du Service Worker.
 *
 * Le garde d'autorisation est appliqué ICI (défense en profondeur) : toute
 * route /employee/* rend « Accès refusé » si le compte n'est pas un coursier.
 * Les pages et actions re-vérifient via le même garde (mémoïsé par requête)
 * pour borner leurs lectures à `employeeId`.
 */
export const metadata: Metadata = {
  title: "Espace livreur",
};

export default async function EmployeeLayout({ children }: { children: ReactNode }) {
  const auth = await requireEmployee();
  if (!auth.ok) {
    return (
      <AuthDenied
        title="Espace livreur — Sugu Express"
        hint="Votre compte n'a pas accès à l'espace livreur de Sugu Express. Connectez-vous avec le compte coursier fourni par votre société de livraison."
      />
    );
  }

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[430px] min-w-0 flex-col overflow-x-clip bg-canvas sm:border-x sm:border-sand">
      <main className="w-full min-w-0 flex-1 overflow-x-clip pb-32">{children}</main>
      <OfflineBanner />
      <EmployeeTabBar />
      <SyncManager />
      <ServiceWorkerRegister />
    </div>
  );
}
