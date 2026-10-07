-- ============================================================
-- SUGU EXPRESS — Migration 006 : admission des commandes payées
-- Ferme le chaînon manquant entre une commande Biolink « payée + livraison »
-- et une mission dispatchable dans `app_sugu`.
--
-- Constat (architecture) : la migration 001 synchronise
-- `app_biolink.orders` → `app_sugu.orders` (trigger idempotent), mais RIEN ne
-- crée la ligne `app_sugu.deliveries` correspondante. Or c'est cette ligne que
-- lit le tableau de bord gestionnaire (`status = 'pending_company_confirm'`)
-- et que dispatche `lib/sugu/dispatch.ts`. Sans elle, aucune commande ne
-- pouvait jamais atteindre une société — la boucle était ouverte.
--
-- Contenu :
--   6.0 PRÉREQUIS Biolink (blocage constaté) : deux clés étrangères des tables
--       d'historique Biolink ne sont pas différées, alors que les triggers qui
--       les alimentent sont des triggers BEFORE INSERT. PostgreSQL contrôle une
--       FK non différée à la fin de CHAQUE instruction : la ligne enfant est
--       donc écrite avant que la ligne parente n'existe → toute écriture
--       échoue (`23503`, ex. « insert or update on table
--       order_status_history violates foreign key constraint »). Conséquence
--       mesurée sur la base partagée : 0 commande, 0 livraison — ni le
--       checkout Biolink ni la demande de livreur ni le chaînage Sugu Express
--       ne peuvent fonctionner. Correctif minimal : rendre ces deux FK
--       différées (le contrôle a lieu au COMMIT, la ligne parente existe).
--   6.1 Répartition produit / espèces (BR-11) : `app_sugu.orders` reçoit
--       `product_total` et `delivery_cash`, miroir de `app_biolink.orders`.
--   6.2 Synchronisation Biolink → Express (fonction remplacée) : ajoute les
--       coordonnées GPS du marchand depuis `app_biolink.profiles` (pin
--       boutique, migration Biolink 018) et les montants ci-dessus. Sans le
--       GPS marchand, le matching des deux extrémités (BR-04) est impossible
--       → aucune société n'est jamais éligible.
--   6.3 Admission (`app_sugu.intake_order`) : crée la mission
--       (`app_sugu.deliveries`, statut `requested`) dès que la commande
--       synchronisée est livrable — distance `haversine_km` + palier
--       `delivery_fee_for` (FR-05/06, BR-02/03), paiement détenu (BR-10).
--       Idempotent : jamais deux missions actives pour une même commande.
--
-- ADDITIF et rétro-compatible. Écrit uniquement dans `app_sugu`, à
-- l'exception de deux points strictement nécessaires au fonctionnement :
--   · `app_biolink.sugu_sync_delivery_order` — remplacée, car la migration 001
--     l'a délibérément placée là pour porter la synchronisation Biolink →
--     Express (§6.2, ajout du GPS marchand et des montants) ;
--   · les FK des tables d'historique Biolink rendues différées (§6.0) — la
--     seule modification de schéma Biolink, et le déblocage indispensable de
--     toute création de commande.
-- Aucune table, aucune donnée et aucune logique métier Biolink n'est modifiée
-- par ailleurs.
--
-- Le dispatch lui-même (classement pondéré D-03, offres à fenêtre de 2 min)
-- reste en TypeScript (`lib/sugu/dispatch.ts`) : il n'est PAS dupliqué en SQL.
-- ============================================================

-- ------------------------------------------------------------
-- 6.0 PRÉREQUIS Biolink — historiques écrits par trigger BEFORE INSERT
--
--     Constat (repris de la section « Contenu ») : sans ce correctif, AUCUNE
--     commande ne peut être créée dans Biolink — donc aucune commande payée ne
--     peut atteindre Sugu Express. Les deux FK sont rendues différées ; les
--     triggers, les tables d'historique et leur sémantique restent identiques.
--
--     Le bloc est idempotent : il ne cible que les FK non encore différées des
--     deux tables d'historique, et n'échoue pas si un nom de contrainte évolue.
--     (Pourquoi différer la FK plutôt que réécrire les triggers : le correctif
--     ne touche aucune logique Biolink, ne dépend d'aucun nom de contrainte en
--     dur, et couvre aussi les écritures futures sur ces deux tables.)
-- ------------------------------------------------------------
DO $$
DECLARE
  v_rec RECORD;
BEGIN
  FOR v_rec IN
    SELECT t.relname AS tbl, c.conname AS con
    FROM pg_catalog.pg_constraint c
    JOIN pg_catalog.pg_class     t ON t.oid = c.conrelid
    JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'app_biolink'
      AND c.contype = 'f'
      AND c.condeferrable = FALSE
      AND t.relname IN ('order_status_history', 'delivery_history')
  LOOP
    EXECUTE format(
      'ALTER TABLE app_biolink.%I ALTER CONSTRAINT %I DEFERRABLE INITIALLY DEFERRED',
      v_rec.tbl, v_rec.con
    );
    RAISE NOTICE 'app_biolink.% : contrainte % différée (prérequis Sugu Express)', v_rec.tbl, v_rec.con;
  END LOOP;
END $$;

-- ------------------------------------------------------------
-- 6.1 Répartition des montants produit / espèces sur la commande
--     Le montant produit payé (détenu par Sugu, libéré à l'OTP) et les
--     espèces de livraison (collectées par le livreur) ne sont JAMAIS
--     confondus (BR-11, W-07/FR-14).
-- ------------------------------------------------------------
ALTER TABLE app_sugu.orders
  ADD COLUMN IF NOT EXISTS product_total NUMERIC(12,2) NOT NULL DEFAULT 0
    CHECK (product_total >= 0);

ALTER TABLE app_sugu.orders
  ADD COLUMN IF NOT EXISTS delivery_cash NUMERIC(12,2) NOT NULL DEFAULT 0
    CHECK (delivery_cash >= 0);

-- ------------------------------------------------------------
-- 6.2 Synchronisation Biolink → Express (fonction remplacée)
--     Ajoute : GPS du marchand, répartition produit / espèces.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_biolink.sugu_sync_delivery_order()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = app_biolink, app_sugu, public
AS $$
DECLARE
  v_merchant_id UUID;
  v_store       RECORD;
  v_customer    RECORD;
  v_address     RECORD;
BEGIN
  -- Règle métier 1 : seulement payée ET en livraison (pas de retrait).
  IF new.status IS DISTINCT FROM 'paid' THEN RETURN new; END IF;
  IF new.delivery_type IS DISTINCT FROM 'delivery' THEN RETURN new; END IF;

  SELECT business_name, whatsapp_number, location_lat, location_lng INTO v_store
    FROM app_biolink.profiles WHERE id = new.store_id;

  -- Marchand (miroir de la boutique Biolink) : créé ou rafraîchi. Les
  -- coordonnées ne sont écrasées que si Biolink en fournit (COALESCE) : un pin
  -- retiré côté Biolink ne doit pas effacer celui qui sert au dispatch.
  -- `biolink_store_id` est UNIQUE → l'upsert est atomique.
  INSERT INTO app_sugu.merchants (biolink_store_id, name, contact, status, lat, lng)
  VALUES (
    new.store_id,
    COALESCE(v_store.business_name, 'Boutique'),
    COALESCE(v_store.whatsapp_number, ''),
    'active',
    v_store.location_lat,
    v_store.location_lng
  )
  ON CONFLICT (biolink_store_id) DO UPDATE
    SET name    = EXCLUDED.name,
        contact = EXCLUDED.contact,
        lat     = COALESCE(EXCLUDED.lat, app_sugu.merchants.lat),
        lng     = COALESCE(EXCLUDED.lng, app_sugu.merchants.lng)
  RETURNING id INTO v_merchant_id;

  SELECT name, phone INTO v_customer FROM app_biolink.customers WHERE id = new.customer_id;
  SELECT gps_lat, gps_lng INTO v_address FROM app_biolink.addresses WHERE id = new.delivery_address_id;

  -- Commande : montants figés côté Biolink (BR-11). Repli sur `subtotal` si
  -- `product_total` est absent (base Biolink antérieure à la migration 018).
  INSERT INTO app_sugu.orders
    (biolink_order_id, merchant_id, recipient_name, recipient_phone, lat, lng,
     fulfillment_type, payment_status, product_total, delivery_cash)
  VALUES
    (new.id, v_merchant_id, COALESCE(v_customer.name, ''), COALESCE(v_customer.phone, ''),
     v_address.gps_lat, v_address.gps_lng, 'delivery', 'paid',
     COALESCE(new.product_total, new.subtotal, 0), COALESCE(new.delivery_cash, 0))
  ON CONFLICT (biolink_order_id) DO UPDATE
    SET payment_status  = EXCLUDED.payment_status,
        recipient_name  = EXCLUDED.recipient_name,
        recipient_phone = EXCLUDED.recipient_phone,
        lat             = COALESCE(EXCLUDED.lat, app_sugu.orders.lat),
        lng             = COALESCE(EXCLUDED.lng, app_sugu.orders.lng),
        product_total   = EXCLUDED.product_total,
        delivery_cash   = EXCLUDED.delivery_cash;

  RETURN new;
END;
$$;

-- ------------------------------------------------------------
-- 6.3 Admission : commande livrable → mission `requested`
--
--     Conditions (toutes issues du PRD) :
--       · commande de type livraison (pas un retrait) ;
--       · extrémités connues : GPS marchand (pin boutique) + GPS client ;
--       · distance ≤ 17,5 km et dans la zone → `delivery_fee_for` non NULL
--         (FR-04/05/06, BR-02/03). Sinon AUCUNE mission : on ne crée pas une
--         demande que personne ne peut servir.
--       · pas de mission déjà active (idempotence, cf. index unique partiel
--         `uq_deliveries_active_per_order` de la migration 001).
--
--     Le paiement produit démarre DÉTENU (`held`) et les espèces ne sont pas
--     encore encaissées : seule la validation OTP les libère (BR-10, FR-12).
--     La valeur de l'OTP n'est jamais écrite dans `app_sugu` (BR-13).
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_sugu.intake_order(p_order_id UUID)
RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = app_sugu
AS $$
DECLARE
  v_order    RECORD;
  v_existing UUID;
  v_distance NUMERIC;
  v_fee      NUMERIC;
  v_delivery UUID;
BEGIN
  SELECT o.id, o.fulfillment_type, o.lat, o.lng, m.lat AS m_lat, m.lng AS m_lng
    INTO v_order
  FROM app_sugu.orders o
  JOIN app_sugu.merchants m ON m.id = o.merchant_id
  WHERE o.id = p_order_id;

  IF NOT FOUND THEN RETURN NULL; END IF;
  IF v_order.fulfillment_type IS DISTINCT FROM 'delivery' THEN RETURN NULL; END IF;

  -- Mission active déjà présente : on renvoie son identifiant (idempotence).
  -- Comparaison ::text : les valeurs d'énum ajoutées par la migration 005
  -- restent utilisables même si ce script tournait dans leur transaction.
  SELECT d.id INTO v_existing
  FROM app_sugu.deliveries d
  WHERE d.order_id = p_order_id
    AND d.status::text IN ('requested', 'pending_company_confirm', 'assigned')
  LIMIT 1;
  IF v_existing IS NOT NULL THEN RETURN v_existing; END IF;

  -- Extrémités inconnues : rien à chiffrer, et aucune mission n'est créée —
  -- exactement comme le refus de Biolink « cette boutique n'a pas enregistré sa
  -- position ». L'admission sera rejouée à la prochaine synchronisation de la
  -- commande (le ON CONFLICT de §6.2 repose toujours `lat`/`lng`, ce qui
  -- redéclenche ce trigger) : le pin doit donc être renseigné avant la
  -- commande, ce qui est le cas normal (réglages boutique).
  IF v_order.lat IS NULL OR v_order.lng IS NULL
     OR v_order.m_lat IS NULL OR v_order.m_lng IS NULL THEN
    RETURN NULL;
  END IF;

  v_distance := app_sugu.haversine_km(v_order.m_lat, v_order.m_lng, v_order.lat, v_order.lng);
  v_fee := app_sugu.delivery_fee_for(v_distance);
  IF v_fee IS NULL THEN RETURN NULL; END IF;

  INSERT INTO app_sugu.deliveries
    (order_id, distance_km, computed_fee, status, payment_release_state, cash_collected)
  VALUES
    (p_order_id, v_distance, v_fee, 'requested', 'held', FALSE)
  RETURNING id INTO v_delivery;

  RETURN v_delivery;
END;
$$;

-- Déclencheur : dès qu'une commande Express apparaît, ou que ses coordonnées
-- deviennent exploitables (adresse renseignée après coup), on tente l'admission.
CREATE OR REPLACE FUNCTION app_sugu.on_order_synced()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = app_sugu
AS $$
BEGIN
  PERFORM app_sugu.intake_order(new.id);
  RETURN new;
END;
$$;

DROP TRIGGER IF EXISTS trg_on_order_synced ON app_sugu.orders;
CREATE TRIGGER trg_on_order_synced
  AFTER INSERT OR UPDATE OF lat, lng ON app_sugu.orders
  FOR EACH ROW EXECUTE FUNCTION app_sugu.on_order_synced();

-- ------------------------------------------------------------
-- 6.4 Rattrapage : marchands et commandes déjà synchronisés
--     (Idempotent — sur une base neuve les deux requêtes ne font rien.)
-- ------------------------------------------------------------
UPDATE app_sugu.merchants m
SET lat = p.location_lat,
    lng = p.location_lng
FROM app_biolink.profiles p
WHERE p.id = m.biolink_store_id
  AND (m.lat IS NULL OR m.lng IS NULL)
  AND p.location_lat IS NOT NULL
  AND p.location_lng IS NOT NULL;

SELECT app_sugu.intake_order(o.id)
FROM app_sugu.orders o
WHERE o.fulfillment_type = 'delivery';

-- ------------------------------------------------------------
-- 6.5 Grants PostgREST + rechargement du cache de schéma (convention projet)
-- ------------------------------------------------------------
GRANT EXECUTE ON FUNCTION app_sugu.intake_order(UUID) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
