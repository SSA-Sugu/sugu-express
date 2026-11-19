# docs/TRACEABILITY.md — PRD → implémentation (Sugu Express)

> Source d'intention : `killer-saas/docs/prd.md` (PRD Sugu Express).
> Ce document lie chaque exigence confirmée à son point d'implémentation.
> Delta espace Support : `docs/PRD_SUPPORT_SPACE_DELTA.md` (W-10, FR-21 → FR-28, BR-17 → BR-22, D-12 → D-16).
> Delta flux COD : `docs/PRD_COD_FLOW_DELTA.md` (W-05 variante, FR-13 révisée, FR-29 → FR-31, BR-10/11 révisées, BR-23 → BR-25, D-17 → D-20).
> Convention de sécurité : toute écriture passe par une action serveur
> service-role après son garde ; la RLS est la défense en profondeur.

## Migrations (`supabase/migrations/`)

| Élément | Fichier | Notes |
|---|---|---|
| `platform_settings.offer_window_minutes=2`, `max_distance_km=17.5` | `005_prd_rules.sql §1.1` | Fenêtre de réponse 2 min (BR-05) ; distance max (BR-03). |
| `delivery_companies.status/approved_at/suspended_at` | `005 §1.2` | Approbation Sugu (FR-02) ; sociétés existantes → `approved`. |
| `company_service_zones` + `company_covers`/`point_in_bbox` | `005 §1.3` | Zones déclarées couvrant retrait + livraison (FR-03/07, BR-04). |
| `in_service_area` + `delivery_fee_for` | `005 §1.4` | Périmètre Ouaga/Saaba (FR-04, BR-03) ; paliers 1000/1500/2000 (FR-06). |
| Nouveaux états `delivery_status` | `005 §1.5` | `no_capacity`, `otp_pending_support`, `returned`, `incident` (blocs DO isolés). |
| `delivery_offers` + index `(delivery_id, rank)` | `005 §1.6` | Offres séquentielles (FR-08, BR-05). |
| Colonnes OTP/paiement/espèces sur `deliveries` | `005 §1.7` | Preuve OTP + libération (FR-12/13, BR-09/10). Jamais de valeur OTP stockée (BR-13). |
| Incidents typés + retour + résolution | `005 §1.8` | `delivery_incidents.type/status/…` (FR-15, BR-12/13). |
| `cash_reconciliations` | `005 §1.9` | Rapprochement espèces (FR-14, BR-14). |
| `delivery_ratings` | `005 §1.10` | Notation optionnelle (FR-16). |
| Rôle `support` + `accounts_single_target` + RLS/grants | `005 §1.11–12` | Matrice de permissions ; `NOTIFY pgrst, 'reload schema';` final. |
| FK différées des historiques Biolink | `006 §6.0` | **Correctif de blocage** : les triggers BEFORE INSERT de `order_status_history`/`delivery_history` écrivaient la ligne enfant avant la ligne parente → `23503`, 0 commande et 0 livraison en base. Sans ce correctif, aucun checkout Biolink ni aucune demande de livreur n'était possible. |
| `vehicle_type` moto / voiture, fils `merchant` uniquement | `007 §7.1–7.2` | Parc moto, voiture optionnelle (aucun vélo), migration des `velo` existants → `moto` ; fils « client » fusionnés dans le fil marchand (sans perte) puis `kind` resserré à `merchant` — décision produit « chat marchand uniquement, destinataire = appel ». |
| `orders.product_total` / `orders.delivery_cash` | `006 §6.1` | Répartition produit payé (détenu) / espèces livreur (BR-11, W-07). |
| `sugu_sync_delivery_order` (remplacée) | `006 §6.2` | Ajoute le GPS marchand (`profiles.location_lat/lng` → `merchants.lat/lng`) et les montants ci-dessus. Sans GPS marchand, le matching des deux extrémités (BR-04) rendait toute société inéligible. |
| `intake_order()` + `trg_on_order_synced` | `006 §6.3` | **Admission** : commande livrable → mission `requested` (distance `haversine_km` + palier `delivery_fee_for`, paiement `held`, espèces non encaissées). Idempotent. |
| Rattrapage + grants | `006 §6.4–5` | Backfill marchands/commandes déjà synchronisés ; `GRANT EXECUTE` ; `NOTIFY pgrst, 'reload schema';`. |
| Espace Support : `support_admin`, sociétés créées par Sugu, litiges, WhatsApp unique, journal d'audit | `012_support_space.sql §1–7` | Additif : `persona_role` + `support_admin` ; contact gestionnaire / créateur / archivage société ; prise en charge + issue de litige ; `support_members` + `support_audit_log` ; RLS/grants support et `NOTIFY pgrst`. |

| Flux COD : `payment_reference` + `payment_status` miroir Biolink → Express | `013_cod_payment_reference.sql §1` | Additif : colonne `app_sugu.orders.payment_reference`, synchronisation alignée sur Sugu 042 + référence et statut en ligne, backfill. Le lien disparaît dès qu'un paiement (lien ou espèces) est référencé. |
| Pont chat coursier ↔ messagerie marchand | `014_courier_merchant_chat_bridge.sql §1–6` | Additif : table `biolink_chat_bridge`, résolution boutique/commande/livraison Biolink, triggers bidirectionnels (`sugu.express_messages` ↔ `app_biolink.messages`, `kind='courier'`) avec garde anti-boucle, rattrapage des fils/messages existants, `auto_reply_off=true`, `NOTIFY pgrst`. Le message du coursier arrive dans l'onglet Messages du marchand, et sa réponse remonte au coursier. |
| Localisation société optionnelle + contraintes | `015_company_location_constraints.sql` | `lat/lng` optionnelles, paires et bornées ; préflight explicite pour les données héritées. Signal faible de dispatch, jamais une condition d'éligibilité. |
| Isolation société / employés / zones | `016_company_tenant_isolation.sql` | Suppression des annuaires larges ; politiques « propre société » via `my_company_id()` et « support » pour `org`/`support`/`support_admin`. |
| Localisation isolée + compte courant | `017_company_locations_and_account_self.sql` | Déplace `lat/lng` vers `company_locations` (aucune politique marchand), migre les données, supprime les colonnes de `delivery_companies`, ajoute `accounts_read_self` et la fonction atomique `update_company_profile`. |

## Workflows W-01 → W-10

| ID | Implémentation |
|---|---|
| W-01 Société créée et approuvée par Sugu | `support/actions#createCompany` (société + compte gestionnaire + zone Ouaga/Saaba, identifiants remis une fois) ; `setCompanyStatus` ; `app/org/companies` ; `dispatch#rankCompanies` (filtre `approved`). |
| W-02 Tarif/éligibilité | `rules#priceRequest` ; miroirs SQL 005 §1.4 ; admission `006 §6.3` (`intake_order` chiffre la mission dès la commande payée) ; `computeFee` déprécié (plus de devis par société). |
| W-03 Dispatch 2 min | `dispatch#rankCompanies/#offerToNextCompany/#sweepPendingDispatch/#sweepExpiredOffersGlobal` ; classement statistiques d'abord (palier 0,02), proximité positive ≤ 5 km, localisation absente neutre ; `requested → offre` puis expiration paresseuse en lecture des surfaces de pilotage (`/company`, `/org`). |
| W-04 Attribution | `manager/actions#acceptRequest/#assignCourier/#reassignCourier/#returnRequestToSugu` ; `demands-list`. Désactivation refusée côté serveur et bouton désactivé tant qu'une livraison vivante (`assigned`, `otp_pending_support`, `incident`) est affectée (`getFleet.onMission`) ; la désactivation bannit le compte Auth, la réactivation le rétablit. |
| W-05 OTP + libération | `employee/actions#submitDeliveryOtp` (+ contrats §10) ; `otp-sheet`. COD : `codLinkStage` / `buildCodPaymentUrl` + `getCodPaymentLink` remettent le lien de paiement des produits avec la mission (attribuée → livrée), `CodPaymentLinkButton` (copie uniquement ; paiement marchand conservé à l'étape livrée) ; la clôture reste l'OTP. |
| W-06 Incident/retour/Support | `reportIssue` typé ; `support#resolveOtpIncident/#confirmMerchantReturnReceived` ; `app/org`. |
| W-07 Rapprochement | `recordReconciliation` (motif d'écart obligatoire) ; onglet Paramètres `app/company/settings#rapprochement` (l'ancienne route `/company/reconciliations` y redirige). |
| W-08 Facture 100 FCFA | Trigger `trg_on_delivery_delivered` (001) : `monthly_invoice_total` ; manuel en V1 (D-08). |
| W-09 Messages scopés | `sendEmployeeMessage` (lecture seule terminale) ; `thread-view` figé. |
| W-10 Console Support / litiges | `app/org` (file + historique) ; `support/actions#claimIncident` / `#unclaimIncident` / `#addIncidentNote` / `#resolveIncident` / `#resolveOtpIncident` / `#confirmMerchantReturnReceived` ; chronologie `support_audit_log`. |

## Exigences FR-01 → FR-20

| ID | Implémentation |
|---|---|
| FR-01 Isolation locataire | Gardes + bornage `company_id/employee_id` à chaque requête ; RLS 016 (sociétés/employés/zones : propre société ou support uniquement) et 017 (localisation dans une table sans accès marchand, lecture de son propre compte). |
| FR-02 Approbation | `setCompanyStatus` ; banner `CompanyStanding` sur `app/company` ; seed `approved`. |
| FR-03 Zones/équipe | `company_service_zones` seedées (`ensureServiceZone`) ; flotte `roster-manager`. |
| FR-04 Périmètre | `inServiceArea` (TS + SQL), bbox Ouaga/Saaba unique (`SERVICE_AREA_BBOX`). |
| FR-05/06 Paliers | `deliveryFeeFor/feeTierLabelFor` (distances non arrondies) + `delivery_fee_for` SQL. |
| FR-07 Matching 2 extrémités | `rankCompanies` exige la couverture des deux extrémités ; la localisation de base n'est jamais une condition d'éligibilité. |
| FR-08 Offres 2 min | `offer_window_minutes` ; `expires_at` ; countdown `demands-list` ; `sweepExpiredOffersForCompany`. |
| FR-09 Accepter/attribuer | `assignCourier` = acceptation + liaison (D-04) ; `reassignCourier` pré-retrait (BR-07). |
| FR-10 4 onglets PWA | Missions/Clients/Messages/Profil + `tab-bar`. |
| FR-11 Séquence jalons | `advanceMission` (ordre serveur, idempotent) ; `delivered` exclu (OTP obligatoire). |
| FR-12 OTP → libération | `submitDeliveryOtp` → `verifyDeliveryOtp` → `released` + `releaseProductPayment` (BR-10). |
| FR-13 Espèces du coursier | `cash_collected` + ligne `cash_reconciliations` à la livraison OTP-validée. **Révisée COD** : le coursier encaisse toujours les frais ; il peut aussi recevoir le prix des produits, qui doit atteindre le marchand par le lien ou une remise d'espèces enregistrée (`merchant_cash_remitted_at`). |
| FR-14 Rapprochement | `recordReconciliation` + page dédiée ; motif requis en cas d'écart. |
| FR-15 Incidents typés | `INCIDENT_TYPE_LABELS`, `reportIssue(type)`, retour `returned` + `confirmMerchantReturn` ; file Support. |
| FR-16 Notation | `delivery_ratings` + contrat `submitRating` ; moyenne en Profil et colonne stats. |
| FR-17 Messages lecture seule | `READ_ONLY_STATUSES` partagé (types) ; serveur + UI figée (FR-17, BR-16). |
| FR-18 Dashboard | `app/company` : équipe, demandes, incidents/retours, clients, stats, rapprochement. |
| FR-19 Profil coursier | `app/employee/profil` : stats + note + historique + véhicule/aide. |
| FR-20 Facture 100 FCFA | Trigger 001 (`platform_fee_per_delivery`) ; agrégats stats. |

## Exigences COD FR-29 → FR-31

| ID | Implémentation |
|---|---|
| FR-29 Lien remis avec la mission | `codLinkStage` (pur) : visible de `assigned` / `to_pickup` / `picked_up` / `to_client` à `delivered`, absent avant affectation, sur commande non COD, et dès qu'une `payment_reference` existe ; `getCodPaymentLink` en repli si `BIOLINK_APP_URL` manquait. |
| FR-30 Envoyer / payer avec le lien | `CodPaymentLinkButton` : copie du lien (envoi depuis l'app du coursier) et ouverture du lien pour régler le marchand ; aucun envoi WhatsApp/SMS intégré. |
| FR-31 Clôture par OTP | Inchangé : `submitDeliveryOtp` refuse la livraison sans code client valide, quel que soit l'état du paiement. |

## Règles BR-01 → BR-16

| ID | Implémentation |
|---|---|
| BR-01 Missions Sugu uniquement | Aucune création externe ; les livraisons naissent de `orders` synchronisés. |
| BR-02 Prix par distance Sugu | `per_km_rate/min_fee` dépréciés (jamais lus) ; `computeFee` déprécié. |
| BR-03 Hors zone / >17,5 km | `priceRequest` → `eligible:false` ; pas de dispatch. |
| BR-04 Double couverture | `company_covers` (TS + SQL) sur les deux extrémités. |
| BR-05 Séquentiel 2 min | Offre unique active ; refus/expiration → rang suivant ; épuisement → `no_capacity`. |
| BR-06 Affectation contraignante | `assignCourier` sans acceptation coursier ; `available=false`. Démarrer le premier jalon (`advanceMission` `to_pickup`) verrouille aussi `available=false` : le bouton Disponibilité bascule sur Indisponible même si l'affectation n'a pas posé le drapeau. |
| BR-07 Réaffectation pré-retrait | `reassignCourier` (bloqué après `picked_up_at`) ; `returnRequestToSugu` sans remplaçant. |
| BR-08 Blocage post-retrait | Assign/réaffectation refusés après `picked_up_at` ; flux incident/Support. |
| BR-09 OTP après retrait | Exige `route_to_client_at` ; anti-abus 3 essais / cooldown 30 s / verrou 15 min. |
| BR-10 Libération OTP/Support | `releaseProductPayment` sur OTP valide ET sur décision Support `release` seulement. **COD** : rien n'est détenu ; le marchand est réglé par le lien ou une remise enregistrée, et l'OTP clôt toujours la livraison. |
| BR-11 Espèces = frais uniquement (online) | **Hors COD**, affichage « à encaisser » = `computed_fee` ; aucun encaissement produit. **COD** : frais en espèces + produits par lien ou espèces tracées ; jamais les deux pour les mêmes produits (BR-24). |
| BR-12 Retour + confirmation | `status='returned'` + `returned_at` ; `confirmMerchantReturn` ; `confirmMerchantReturnReceived` (Support). |
| BR-13 Support OTP, pas de reset | Escalade `otp_pending_support` ; libération uniquement via `resolveOtpIncident`. |
| BR-14 Espèces internes | `cash_reconciliations` par société ; Sugu Express = registre, pas dépositaire. |
| BR-15 Facture manuelle | `monthly_invoice_total` cumulé par trigger ; aucune collecte automatisée (D-08). |
| BR-16 Messages scopés/figés | Scopage `employee_id/delivery_id` + `READ_ONLY_STATUSES` serveur et UI. |

## Décisions D-01 → D-11

D-01 GPS à vol d'oiseau (`haversineKm`) · D-02 paliers 1000/1500/2000 (`FEE_TIERS`) ·
D-03 offres séquentielles statistiques d'abord — capacité 4/7, vitesse 2/7, fiabilité 1/7, palier 0,02 ; proximité positive ≤ 5 km, absente/lointaine neutre (`dispatch-ranking`) · D-04 affectation
contraignante · D-05 OTP client soumis par le coursier · D-06 espèces société,
registre Sugu Express · D-07 incident/Support + retour marchand post-retrait ·
D-08 facture 100 FCFA manuelle (automation différée) · D-09 checkpoints honnêtes
(pas de GPS live) · D-10 dénominateur KPI proposé (validation en attente) ·
D-11 rétention à définir avant production (différé).

## Couture Sugu (hors `app_sugu`, hors `app_biolink`)

`lib/sugu/integrations/contracts.ts` (`SuguCommerce`) + `adapter.ts` (bascule
`SUGU_COMMERCE_URL` distant / local déterministe, `SUGU_DEV_VALID_OTP` pour les
tests). Aucune écriture `app_biolink` dans l'app.

## Entrée des commandes (Biolink → Express)

| Étape | Où | Détail |
|---|---|---|
| Commande payée + livraison | Biolink `createOrder` | `status='paid'`, `delivery_type='delivery'`, `product_total`/`delivery_cash`, OTP généré. |
| Miroir commande | `001 §11` (trigger) + `006 §6.2` | `app_biolink.orders` → `app_sugu.orders` ; le GPS marchand (`profiles.location_lat/lng`) alimente `merchants.lat/lng`. |
| Miroir marchand | `006 §6.2` | Upsert `app_sugu.merchants` (nom, contact, GPS). |
| **Admission** | `006 §6.3` (`intake_order` + `trg_on_order_synced`) | Crée la mission `deliveries` en `requested`, distance `haversine_km`, frais `delivery_fee_for`, paiement `held`. Idempotent. |
| **Dispatch** | `dispatch#sweepPendingDispatch` (lecture `/company` et `/org`) | `requested` → première offre classée (D-03, fenêtre 2 min). Aucun candidat → `no_capacity`. |
| Expiration | `dispatch#sweepExpiredOffersGlobal` (lecture `/company` et `/org`) | Offres dépassées → rang suivant, toutes sociétés confondues. |

## Lien de paiement COD (Biolink)

Configurer `BIOLINK_APP_URL` côté serveur Sugu Express avec l'URL HTTPS publique
de l'application Biolink. Le lien du livreur (`/cod-pay/<commande>`) est remis
avec la mission COD dès qu'elle est attribuée, avec les coordonnées du client ;
il ouvre le paiement LigdiCash **avec redirection** des produits uniquement. Le
même lien sert au client ou au coursier. Les frais de livraison restent dus en
espèces. Après confirmation, le miroir Express marque le règlement marchand
`paid_online` avec la référence LigdiCash et ne crée plus de remise d'espèces
marchand en double. Le même lien mène ensuite au suivi de la commande ; le suivi
Biolink affiche la référence et re-vérifie le paiement côté serveur. Le dashboard
coursier doit être actualisé pour refléter le statut confirmé.

### Limite connue

La référence relie le paiement à la commande, mais ne permet pas de distinguer si le client ou le coursier a initié le payin. Si le coursier règle en ligne avant la validation OTP, le système ne sait pas non plus prouver qu'il avait déjà encaissé les espèces produits : cette déclaration/réconciliation reste à ajouter si cette preuve est exigée pour l'exploitation.

## Outils de test

| Commande | Effet |
|---|---|
| `npm run seed:manager` / `seed:employee` / `seed:support` | Comptes auth + liaisons `accounts` (société approuvée + zone Ouaga/Saaba, coursier, support). |
| `npm run seed:order` | **Commande payée + livraison** de bout en bout (boutique de test avec pin GPS, client + adresse GPS, commande `paid`, OTP affiché). `SEED_ORDER_CLEAN=1` purge les précédentes ; `SEED_ORDER_OTP=123456` fige le code. |
| `npm run typecheck` / `npm run lint` / `npm run build` | `tsc --noEmit` · ESLint `--max-warnings=0` · build Next (16 routes). |

## Canaux de contact coursier (décision produit)

| Acteur | Canal dans Sugu Express | Détail |
|---|---|---|
| Marchand (boutique de retrait) | **Fil intégré + appel** | `openMissionChat` ouvre/crée le fil `kind='merchant'` ; la carte de mission propose « Contacter le marchand » ; `Messages` ne liste que les marchands ; composition verrouillée en lecture seule après clôture (BR-16). Migration 014 : chaque fil/message est répliqué dans `app_biolink.conversations/messages` (`kind='courier'`), donc l'onglet Messages du marchand le reçoit et sa réponse revient au coursier. |
| Destinataire (client) | **Appel téléphonique UNIQUEMENT** | Pas de fil intégré : la carte de mission (« Client à livrer — appel uniquement », `tel:`) et la fiche client (onglet `Clients`) ne proposent que l'appel vers le numéro du destinataire, visible uniquement sur mission attribuée. |

## Véhicules (décision produit)

| Élément | Règle |
|---|---|
| Parc | Moto (`moto`) uniquement affichée ; voiture (`car`) représentable par le modèle (optionnelle, non proposée dans l'interface). Le vélo n'est pas supporté. |
| Source unique | `VEHICLE_LABELS` + coercition `toVehicleType` dans `lib/sugu/format.ts` — toute valeur inconnue (y compris un ancien `velo` ou un `null` de base non migrée) retombe sur « Moto ». |
| Base | Migration 007 : `vehicle_type` migré `velo` → `moto`, CHECK resserré à `('moto','car')`. |

## Espace Support — rôles (delta PRD §7)

| Rôle | Accès |
|---|---|
| Dev principal (`support`, `org`) | Sociétés, équipe support, réglages et journal, en plus des litiges. `requireSupportOwner` + capacités `manage_companies`, `manage_support_team`, `manage_support_settings`, `view_audit_log`. |
| Admin support (`support_admin`) | Litiges et historique uniquement (`view_disputes`, `resolve_incident`, `release_block_payment`, `confirm_return`). Pages sociétés / équipe / journal : `OwnerOnlyNotice` ; actions refusées côté serveur. |
| Gestionnaire (`company`) / coursier (`employee`) | Inchangés ; le numéro WhatsApp support est affiché si configuré (en-tête gestionnaire, fiche d'aide coursier). |

## Exigences Support FR-21 → FR-28, règles BR-17 → BR-22

| ID | Implémentation |
|---|---|
| FR-21 Création société + gestionnaire | `support/actions#createCompany` : société, compte `accounts` (rôle `company`), zone par défaut Ouagadougou + Saaba, mot de passe temporaire renvoyé une seule fois (`CredentialsCard` / WhatsApp pré-rempli), puis changement obligatoire via `/set-password` à la première connexion. |
| FR-22 Modifier / reset / supprimer-archiver | `updateCompany`, `resetCompanyPassword`, `deleteCompany` (suppression si aucune livraison ni offre ; sinon archivage + bannissement des comptes), `restoreCompany` (retour `pending`). |
| FR-23 Admins support | `addSupportAdmin`, `setSupportAdminActive`, `removeSupportAdmin`, `resetSupportAdminPassword` ; page `/org/team` (dev principal) ; `support_members.active` vérifié à chaque requête. |
| FR-24 Tous les litiges + historique | `getSupportQueue` (aucun filtre par rôle) ; `DisputesBoard` : à traiter / historique, filtres à décider / non pris en charge / mes dossiers, recherche. |
| FR-25 Prise en charge, notes, résolution motivée | `claimIncident` / `unclaimIncident` (reprise réservée au dev principal), `addIncidentNote`, `resolveIncident` (motif obligatoire, issue `resolved` / `no_action` / `founded`). |
| FR-26 WhatsApp pré-rempli | `lib/sugu/support/whatsapp.ts` (`wa.me`, message modifiable) + `WhatsAppLink` dans la carte litige et les identifiants. |
| FR-27 Numéro WhatsApp unique | `platform_settings.support_whatsapp_number` ; `updateSupportWhatsapp` ; affiché sur `/login`, l'en-tête `/company` et la fiche d'aide `/employee/profil`. Absent → aucun lien. |
| FR-28 Journal d'audit | `support_audit_log` + `logAudit` (acteur, rôle, objet, motif, horodatage) ; page `/org/activity` réservée au dev principal ; `actor_name` conservé après suppression d'un admin. |
| BR-17 Aucune inscription | `/login` et `LoginForm` indiquent l'accès sur invitation ; seuls `createCompany` et `addSupportAdmin` créent des comptes (le gestionnaire crée ses coursiers). |
| BR-18 Sociétés réservées au dev principal | `requireSupportOwner` + `manage_companies` / `verify_suspend_company` ; un admin reçoit `forbidden` côté serveur. |
| BR-19 Admins limités aux litiges | `requireSupportOwner` sur `/org/companies`, `/org/team`, `/org/activity` ; `OwnerOnlyNotice` n'est qu'un écran, le refus est serveur. |
| BR-20 Archiver une société avec historique | `deleteCompany` : livraisons vivantes refusées ; 0 livraison + 0 offre → suppression définitive ; sinon `archived_at` + statut `suspended` + comptes bannis. |
| BR-21 Mots de passe temporaires | `generateTemporaryPassword` (crypto) ; jamais stocké ; affichage unique ; changement forcé pour les comptes gestionnaires ET coursiers (`app_metadata.sugu_must_change_password` → `/set-password`) ; un mot de passe perdu est réinitialisé (nouvelle valeur), jamais retrouvé. |
| Accès coursier créé par le gestionnaire | `manager/actions#addFleetMember` crée `auth.users` + `app_sugu.accounts` (rôle `employee`) avec le même mécanisme que les comptes société/support, et renvoie `IssuedCredentials` (`CredentialsCard`). Connexion par **téléphone ou email** : `lib/auth/identifier.ts` résout le numéro vers l'email technique ; sans email fourni, une adresse technique `coursier.<id>@sugushops.com` est utilisée (domaine produit réel, surchargeable par `SUGU_COURIER_EMAIL_DOMAIN`, jamais affiché). `resetFleetPassword` régénère un mot de passe temporaire depuis la fiche coursier et lève un éventuel bannissement Auth. |
| BR-22 Numéro unique | Même implémentation que FR-27 ; numéro vide → `null` et aucun lien affiché. |

## Paramètres gestionnaire (self-service)

| Élément | Implémentation |
|---|---|
| Onglet Paramètres | `app/company/settings`, dernier onglet de `CompanyNav` ; le rapprochement y conserve ses KPI et `ReconciliationView`. `/company/reconciliations` redirige vers `#rapprochement`. |
| Profil | `manager/actions#updateManagerProfile` — `delivery_companies.manager_name/phone/email`, écriture bornée à `companyId` ; l'email de contact n'est pas l'identifiant de connexion. |
| Société | `manager/actions#updateCompanyInfo` — `name`, `contact` ; `revalidatePath("/company", "layout")` pour l'en-tête et le `PersonaBar`. |
| Sécurité | `manager/actions#changeManagerPassword` — mot de passe actuel vérifié sur un client Supabase isolé, puis `auth.updateUser` ; révocation des autres sessions. L'email de connexion (`auth.users`, partagé avec Biolink) reste en lecture seule. |

## Règles COD BR-23 → BR-25

| ID | Implémentation |
|---|---|
| BR-23 Lien = produits seulement | `/cod-pay/<order>` ne couvre que les produits ; les frais restent affichés « à encaisser » (`computed_fee`) et ne passent jamais par le lien. |
| BR-24 Pas de double paiement | `codLinkStage` masque le lien dès qu'une `payment_reference` existe (paiement en ligne ou `CASH-REMITTED-…`) ; l'UI avertit de ne pas envoyer le lien à un client ayant payé en espèces. Aucune détection automatique (D-18). |
| BR-25 Coursier paie le marchand | Le coursier peut payer le marchand avec le lien après avoir encaissé les espèces : il conserve les espèces en remboursement. Pas de portefeuille ni de registre coursier en V1. |

## Décisions Support D-12 → D-16

D-12 sociétés créées par le dev principal · D-13 les admins support peuvent libérer / bloquer un paiement (retrait = une ligne de `MATRIX.release_block_payment`) · D-14 suppression dure sans historique, archivage sinon · D-15 liens `wa.me`, pas de WhatsApp Cloud API · D-16 mot de passe temporaire affiché une fois, puis changement forcé à la première connexion pour les gestionnaires.

## Décisions COD D-17 → D-20

D-17 lien remis dès l'attribution, avec les coordonnées client (décision utilisateur) · D-18 double paiement espèces + lien : avertissement, pas de détection · D-19 le coursier paie le marchand avec ses propres moyens, remboursé par les espèces encaissées · D-20 aucune preuve d'encaissement des espèces avant paiement par lien (différé).
