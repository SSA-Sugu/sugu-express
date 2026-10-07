# PLAN-UI-V3 : « Route Board » — Redesign marchand + livreur (spec verrouillée)

**Milestone:** UI v3
**Spec source:** `.planning/DESIGN-V3.md` (mockups verrouillés `all-screens-v1.html`, session brainstorm 2026-08-16)
**Portée:** Espace marchand (light) + espace livreur (dark). Hors périmètre : `/company`, `/org`, login/onboard (inchangés).

## 1. Fondations (fait)
- Tokens nuit (`night-*`) + citron (`lime-*`) dans `app/globals.css`, utilitaires `.surface-night`, `.card-night`, `.btn-lime`, `.btn-night`, `.chip*`, `.search-pill`, `.progress-line --night`, `.sheet --night`, `.sheet-handle`, `.avatar`.
- `components/ui.tsx` : `HeroCard` étendu (title ReactNode, display, cta, night), `ParcelCard` compact (id mono, pill statut, lignes, progress, foot, night), `ProgressLine`, `GroupCard`, `ProfileRow`, `DeliveryStatusPill night`, `SectionTitle night`, `PageHeader night`.
- `components/ui-client.tsx` : `BottomSheet` (night, onClose), `FilterChips` (night).
- `lib/sugu/format.ts` : `shortId`, `initials`.
- `components/nav/TabBar.tsx` : 5 onglets (2 + Chat central surélevé + 2), `tone: "light" | "dark"`, icône `home`.
- `components/map/MapView.tsx` : polyligne route (pointillés, `routeColor`), `staticView`.

## 2. Espace marchand (fait)
- `app/merchant/layout.tsx` : onglets Accueil · Commandes · [Chat] · Sociétés · Profil.
- `app/merchant/page.tsx` : centre de commande (héros pétrole, stats, commandes récentes, lien commandes).
- `app/merchant/companies/page.tsx` (nouveau) + `components/merchant/CompanyMap.tsx` réécrit : search-pill, chips Toutes/À proximité/Meilleur tarif, carte, bottom sheet société (employés, chat livreur).
- `components/merchant/OrderList.tsx` + `app/merchant/orders/page.tsx` : filtres + ParcelCard compacts.
- `app/merchant/chat/page.tsx` : bannière contexte livraison (`getConversationWithContext`).
- `app/merchant/profile/page.tsx` : avatar initiales + GroupCard/ProfileRow (Boutique liée, Préférences, déconnexion).

## 3. Espace livreur (fait)
- `app/employee/layout.tsx` : chrome sombre, onglets Accueil · Jobs · [Chat] · Clients · Profil.
- `app/employee/page.tsx` : cockpit — héros nuit « Prêt à bouger ? » + interrupteur disponibilité (citron), prochaine livraison (ProgressLine, « Ouvrir la route »), tuiles En cours/Livrées/Revenu, Mes courses.
- `app/employee/deliveries/page.tsx` + `components/employee/JobList.tsx` : Segmented À livrer/Terminées, ParcelCard nuit, CTA « Livré » (`completeDelivery`), « Ouvrir la route ».
- `app/employee/route/page.tsx` (nouveau) + `components/employee/RouteMap.tsx` : carte plein écran, polyligne retrait→dépôt, bottom sheet prochaine étape (Appeler `tel:` / Chat / Naviguer GMaps), données réelles (`getEmployeeDeliveries`).
- `app/employee/clients/page.tsx` (nouveau) + `components/employee/ClientsMap.tsx` : chips Récents/Plus de livraisons, carte citron, bottom sheet stats + « Démarrer un chat » (`?merchant=` → `getOrCreateConversation`).
- `app/employee/chat/page.tsx` : paramètre `merchant`, bannière contexte livraison, onglets/PageHeader nuit.
- `app/employee/profile/page.tsx` : profil nuit + statistiques calculées depuis les livraisons réelles.
- Queries ajoutées (lecture seule, zéro écriture) : `getEmployeeClients` (stats par marchand), `getEmployeeProfile` (employé + société), join `merchant(name)` dans `getEmployeeDeliveries`.

## 4. Règles respectées
- Zéro écriture vers `app_biolink`, zéro modification SQL — ajouts = lectures service-role uniquement.
- Aucune donnée fictive : pas de « jobs disponibles » ni ETA (dispatch interne société, règle métier 4).
- IA marchand/livreur conservée (commandes → sociétés → livreur ; courses affectées par la société).
- Routes/actions/RLS/copie FR inchangées.
- `/company`, `/org`, login/onboard intacts.

## 5. Vérification (fait)
- `npx eslint . --max-warnings=0` : propre.
- `npm run build` : propre — 21 routes dynamiques.

## 6. Hors périmètre (rejeté)
- « Available jobs » / ETA temps réel (données fictives interdites).
- Onboarding, commandes legacy, espace société/org.
- Déconnexion des fonctionnalités Biolink (commandes payées+livraison uniquement).