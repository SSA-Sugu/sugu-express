# Sugu Express — UI v3 Design Spec « Route Board »

Date: 2026-08-16 · Status: approved · Identity: **« Pétrole & Crème », actions Feuille/Citron, espace livreur nocturne**
Source: brainstorm session locked — `all-screens-v1.html` (merchant command center, companies map with bottom sheet, driver shift cockpit, route cockpit, clients map, delivery-context chat, grouped profile).

## 1. Direction verrouillée

> « petrol navigation and map surfaces, leaf/citrus primary actions, warm cream background, compact delivery cards, bottom sheets for maps, and the existing merchant/driver information architecture. »

- **Marchand (clair)** : fond crème chaud, navigation/hero pétrole, actions primaires feuille (#0A9A55), carte = découverte de sociétés (filtres + bottom sheet).
- **Livreur (nocturne)** : fond sombre #111816, surfaces pétrole-noir, accents citron #D8FF33 (actions, statuts, pins actifs), carte reste claire (tuiles OSM).
- **Chat et Profil = surfaces partagées** : restent claires pour les deux personas (comme dans la spec SHARED).
- **No orange.** Le vert feuille n'apparaît que sur actions primaires/statuts réussis (clair) ; le citron remplace le vert sur les surfaces sombres.

## 2. Tokens ajoutés (app/globals.css)

- `night` (espace livreur) : 950 #0B100E · 900 #111816 (fond) · 800 #1B231F · 700 #222B26 (surface) · 600 #2C3630 · 500 #344039 (bordures) · 400 #96A69D (muet) · 300 #C3CDC5 · 100 #EEF2EE · 50 #F5F7F4 (texte).
- `lime` (action primaire nocturne) : 300 #E3FF66 · 400 #D8FF33 · 500 #B9DD2B ; texte sur citron = #183019.
- Utilitaires : `.surface-night` (dégradé héro sombre), `.btn-lime`, `.card-night`, `.chip`, `.search-pill`, `.progress-line` (piste + remplissage), `.sheet` (bottom sheet), `.avatar` (cercle initiales).

## 3. Écrans marchand

| Écran | Contenu | Données réelles |
|---|---|---|
| `/merchant` (Home, command center) | Hero pétrole « Envoyez tout. Suivez tout. » + pill « X livraisons actives » + CTA « ＋ Nouvelle livraison » ; carte « Livraison active » (id court, pill statut, route, progress-line, livreur + frais) ; « Commandes récentes » (3 dernières) + « Tout voir → » | `getMerchantOrders` |
| `/merchant/orders` | Segmented En cours / Livrées / Toutes ; cartes compactes (id mono, pill statut, route → destinataire, progress-line, employé + frais, CTA Demander/Suivre) | `getMerchantOrders` + `sweepExpiredDeliveriesForMerchant` |
| `/merchant/companies` (nouveau) | Search-pill + chips (Toutes / À proximité / Meilleur tarif) + carte pins + **bottom sheet** société (infos, employés, chat) | `getCompaniesWithEmployees` |
| `/merchant/orders/[orderId]` | Poli : Stepper + blocs destinataire + récap frais + CTA (logique inchangée) | inchangé |
| `/merchant/chat` | Bannière contexte livraison (id + statut + route) quand la conversation est liée à une livraison ; bulles pétrole/clair ; envoi feuille | join delivery | 
| `/merchant/profile` | Avatar initiales centré + pill « Boutique vérifiée » ; cartes groupées (Boutique liée, Préférences) ; déconnexion | profil Biolink |

## 4. Écrans livreur (nocturne)

| Écran | Contenu | Données réelles |
|---|---|---|
| `/employee` (Shift cockpit) | Hero sombre « Prêt à bouger ? » + pill disponibilité + interrupteur ON ; « Prochaine livraison » (id, retrait, progress, dépôt + frais citron, « Ouvrir la route → ») ; tuiles En cours / Livrées / Revenu ; « Mes courses » | `getEmployeeDeliveries` — pas de « jobs disponibles » (règle 4 : dispatch interne, pas d'acceptation employé) |
| `/employee/deliveries` (Jobs) | Segmented À livrer / Terminées ; cartes nocturnes + Stepper + CTA « Livré » ; « Ouvrir la route » sur la course active | `getEmployeeDeliveries` |
| `/employee/route` (nouveau, cockpit route) | Carte plein écran (polyline retrait→dépôt si GPS dispo) + bottom sheet « Étape suivante » (destinataire, distance) + actions Appeler (tel:) / Chat / Naviguer (GMaps) | livraison assignée active |
| `/employee/clients` (nouveau) | Carte nocturne + chips (Récents / Plus de livraisons) + bottom sheet client (nom, nb livraisons, dernière date, « Démarrer un chat », historique) | `getEmployeeMerchants` + livraisons |
| `/employee/chat` | Idem marchand (surface partagée claire) | inchangé |
| `/employee/profile` | Avatar initiales + pill « Livreur vérifié » ; cartes groupées (Compte, Statistiques, Préférences) ; déconnexion | profil employé |

## 5. Navigation

- TabBar 5 onglets, Chat central surélevé conservé : marchand = Accueil · Commandes · [Chat] · Sociétés · Profil ; livreur = Accueil · Jobs · [Chat] · Clients · Profil.
- `tone` clair (crème) / sombre (night) — livreur en sombre.
- Ordre visuel des mockups respecté (Sociétés 3ᵉ / Clients 3ᵉ) via groupes gauche/droite.

## 6. Hors périmètre

Aucune SQL, aucune écriture `app_biolink`, aucune action/query modifiée (sauf ajout de join lecture chat→livraison). Dashboards société/org non retouchés (v2 conservée). Pas de nouvel état métier : « jobs disponibles », ETA temps réel, photos/preuve de livraison = hors périmètre (aucune donnée en base).

## 7. Plan de test

`npx eslint . --max-warnings=0` + `npm run build` propres ; revue visuelle des 2 surfaces mobiles ; `rg "ardoise|ivoire"` = 0.