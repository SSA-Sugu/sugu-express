# Sugu Express — UI v2 Design Spec

Date: 2026-08-16 · Status: approved · Identity: **« Pétrole & Crème », accent Feuille**
Références: Parcel Delivery App UI Kit (Wefafa) — héros dégradés, tuiles de stats, pills,
tab bar à bouton central surélevé, steppers de suivi, pins carte circulaires.
Décisions utilisateur: Sugu ≠ Biolink (identité propre) ; pas d'orange ; **vert premium
réservé aux actions primaires** ; même langage sur les dashboards desktop.

## 1. Tokens (app/globals.css, Tailwind v4 @theme)

- `petrol` (marque) : 50 #F0F7F7 · 100 #DCEDED · 200 #BBDDE0 · 300 #8CC4C9 ·
  400 #57A3AB · 500 #35868F · 600 #256E78 · 700 #1C5961 · 800 #0F3E43 ·
  900 #0A2F34 · 950 #061F23
- `leaf` (actions primaires UNIQUEMENT) : 50 #EDFBF2 · 100 #D4F6E0 · 200 #A8ECC3 ·
  300 #6FDD9E · 400 #38C97B · 500 #14B263 · 600 #0A9A55 · 700 #0B7C47 ·
  800 #0D623B · 900 #0B5132
- `cream` (fonds) : 50 #FBF9F4 · 100 #F6F2E9 · 200 #ECE5D6 · 300 #DED3BC
- `ink` #0C2225 (texte sur clair) · blanc · `warn` #B45309/#FDF0DD · `danger` #BE4040/#FBEAE8
- Fonts inchangées : Bricolage Grotesque (display) + Outfit (texte).
- Formes : cartes `rounded-3xl` ; boutons/pills `rounded-full` ; inputs formulaire
  `rounded-2xl` ; champs recherche pill ; ombres douces + glow vert sur CTA.
- Discipline : jamais de hex ad-hoc dans les composants ; le vert n'apparaît que sur
  CTA primaire, toggles actifs, statuts « livré/succès », indicateur actif de nav.

## 2. Utilitaires CSS

- `.surface-petrol` : dégradé radial clair sur petrol-800→900 (héros, headers).
- `.btn-primary` = leaf-600 (+ glow), hover leaf-700 · `.btn-petrol` = petrol-800 ·
  `.btn-outline` bordure petrol-200 · `.btn-ghost` · `.btn-danger`.
- `.card` blanc rounded-3xl bordure cream-200 ombre douce · `.card-hover`.
- `.input-base` rounded-2xl · `.pill` · `.eyebrow` (mono, petrol-500).
- `.tile-hero` : bg-white/10 border-white/15 rounded-2xl (tuiles dans héros).
- Animations existantes conservées (fade-in, slide-up, reveal-*).

## 3. Inventaire composants (components/ui.tsx + nav)

- `HeroCard({greeting,title,pills,tiles,icon})` : héros dégradé petrol.
- `StatTile({icon,value,label,tone})` : dans héros (white/10) ou clair (card).
- `ToggleCard` : carte blanche, point vert, libellé + interrupteur (dispo employé).
- `BannerCard({icon,title,body,tone,onDismiss})` : bannière douce (résumé hebdo).
- `ParcelCard({header: id+pill+fee, rows[], action})` : listes commandes/livraisons/devis.
- `Stepper({status})` : timeline horizontale requested→confirm→assigned→delivered,
  coches leaf, ligne petrol-200.
- `Segmented({options,value,onChange})` : contrôle pill (filtres).
- `DeliveryStatusPill` : requested cream-200/ink · pending warn · assigned petrol-100/700 ·
  delivered leaf-100/700 · closed cream-200/muted.
- `EmptyState`, `Field`, `PageHeader`, `SectionTitle` : restylés tokens v2.
- `TabBar` : barre blanche, icônes petrol-400, actif petrol-800 + point leaf ;
  bouton central surélevé rounded-2xl petrol-800 (navigation, pas CTA).
- `Sidebar` (web) : petrol-900, texte blanc, item actif bg-white/10 + barre leaf.
- Pins carte : disques petrol-800 anneau blanc icône blanche ; livré = leaf-600
  (divIcon Leaflet dans MapView/ClientsMap/CompanyMap).

## 4. Traitement par surface (logique/queries inchangées, copy FR conservée)

- **Login/Onboard** : fond cream, marque petrol (carré rounded-2xl + icône scooter),
  titre display, CTA leaf, cartes persona icône+description.
- **Employé** : home = HeroCard « Espace Livreur » + pills + 3 tuiles
  (À prendre/En cours/Livrées) + ToggleCard dispo + carte livraison active (teinte leaf,
  « Toucher pour continuer ») + BannerCard résumé + liste « Mes courses » (ParcelCard).
  Livraisons = Segmented + ParcelCard + actions leaf (Accepter/Livré).
  Carte = plein écran + barre basse résumé (distance/durée/ETA).
  Chat = header petrol, bulles blanc/petrol, envoi leaf. Profil = avatar + pills + menus.
- **Marchand** : home = HeroCard boutique + stats + section « Devis reçus » ParcelCard
  triée du moins cher + bouton leaf « Confier » ; carte pins circulaires.
  Commandes = Segmented (En cours/Livrées/Toutes) + ParcelCard.
  Détail = Stepper + blocs adresse + carte récap frais + CTA leaf (avis si livrée).
- **Société (web)** : Sidebar petrol ; dashboard = bande héro stats + cartes
  confirmation (compte à rebours, Accepter leaf / Refuser outline) + dispatch (select +
  CTA leaf) + historique ParcelCard. Employés = grille cartes + formulaire.
  Réglages = carte tarifs + save leaf. Facture = grand chiffre + détail.
- **Org (web)** : héro + cartes sociétés (stats) + carte revenu plateforme accent leaf.

## 5. Hors périmètre

Aucune nouvelle dépendance ; aucune route/reqête/action modifiée ; pas de dark mode ;
pas d'orange ni teinte supplémentaire ; Biolink inchangé.

## 6. Plan de test

`npx eslint . --max-warnings=0` + `npm run build` propres ; revue visuelle des 4
surfaces en dev ; vérification que le vert n'apparaît que sur actions primaires/statuts.
