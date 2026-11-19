import { redirect } from "next/navigation";

/**
 * app/company/reconciliations/page.tsx
 * Ancienne route du rapprochement des espèces (W-07, FR-14, BR-14).
 * Le rapprochement vit désormais dans l'onglet Paramètres, sous
 * `#rapprochement` : on conserve cette URL pour les favoris et les liens
 * existants (docs, scripts de seed).
 */
export default function ReconciliationsPage() {
  redirect("/company/settings#rapprochement");
}
