-- ============================================================
-- SUGU EXPRESS — Migration 013 : référence de paiement COD
--
-- Le lien de paiement des produits (`/cod-pay/<commande>` sur Biolink) est
-- remis au coursier avec la mission COD, dès qu'elle est attribuée. Il doit
-- disparaître dès que les
-- produits sont réglés : paiement par lien (référence LigdiCash) OU remise
-- physique des espèces (Sugu 042 écrit `CASH-REMITTED-…` sur la commande).
--
-- La synchronisation Biolink → Express de Sugu 042 copie déjà
-- `payment_method` / `payment_status` mais pas `payment_reference`. Cette
-- migration ajoute la colonne miroir et aligne la fonction de synchronisation
-- (version 042 + référence), puis backfill les commandes déjà miroirées.
--
-- Prérequis : `app_biolink.orders.payment_reference` (Sugu 037), le trigger de
-- synchro (Sugu 040) et la version COD de `sugu_sync_delivery_order()` (Sugu 042).
-- La colonne `app_biolink.orders.payment_status` est normalement ajoutée par
-- Biolink 060 ; 013 la garantit de façon idempotente pour pouvoir être exécutée
-- avant 060 sans échouer. 060 reste la migration canonique côté Biolink.
-- Les frais de livraison (`delivery_cash`) ne sont jamais inclus dans
-- `payment_status` : ils restent toujours encaissés en espèces.
-- Additif uniquement.
-- ============================================================

-- La colonne Biolink est normalement créée par 060. Le garde-fou idempotent
-- évite l'erreur 42703 si 013 est lancée en premier sur une base alignée avant 060.
ALTER TABLE app_biolink.orders
  ADD COLUMN IF NOT EXISTS payment_status TEXT;

ALTER TABLE app_sugu.orders
  ADD COLUMN IF NOT EXISTS payment_reference TEXT;

-- Synchronisation Biolink → Express : reprise de la version 042 (commandes COD
-- admissibles, payment_method/status) + `payment_reference`.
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
  v_is_deliverable BOOLEAN;
  v_pay_status  TEXT;
  v_pay_method  TEXT;
BEGIN
  -- Uniquement les livraisons (le retrait en boutique ne concerne pas Express).
  IF new.delivery_type IS DISTINCT FROM 'delivery' THEN
    RETURN new;
  END IF;

  -- Éligibilité : commande payée en ligne, ou paiement à la livraison confirmé.
  v_is_deliverable := (new.status = 'paid') OR
                      (new.payment_method = 'cash_on_delivery' AND new.status IN ('preparing', 'ready', 'delivered'));

  IF NOT v_is_deliverable THEN
    RETURN new;
  END IF;

  v_pay_method := COALESCE(new.payment_method, CASE WHEN new.status = 'paid' THEN 'online' ELSE 'cash_on_delivery' END);
  -- Une commande COD réglée par lien reste « COD » côté méthode, mais porte le
  -- statut en ligne : sans cela, Express réafficherait le lien après paiement.
  -- `payment_status` ne décrit que les PRODUITS ; `delivery_cash` reste toujours
  -- encaissé en espèces par le coursier, que la commande soit COD ou directe.
  -- Le repli sur la référence couvre les commandes COD réglées avant Biolink 060.
  v_pay_status := CASE
    WHEN new.payment_status = 'cash_on_delivery_paid_online' THEN 'cash_on_delivery_paid_online'
    WHEN v_pay_method = 'cash_on_delivery'
         AND new.payment_reference IS NOT NULL
         AND new.payment_reference NOT LIKE 'CASH-REMITTED-%'
      THEN 'cash_on_delivery_paid_online'
    WHEN v_pay_method = 'cash_on_delivery' THEN 'cash_on_delivery'
    ELSE 'paid'
  END;

  SELECT business_name, whatsapp_number, location_lat, location_lng INTO v_store
    FROM app_biolink.profiles WHERE id = new.store_id;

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

  INSERT INTO app_sugu.orders
    (biolink_order_id, merchant_id, recipient_name, recipient_phone, lat, lng,
     fulfillment_type, payment_status, payment_method, payment_reference,
     product_total, delivery_cash)
  VALUES
    (new.id, v_merchant_id, COALESCE(v_customer.name, ''), COALESCE(v_customer.phone, ''),
     v_address.gps_lat, v_address.gps_lng, 'delivery', v_pay_status, v_pay_method,
     new.payment_reference,
     COALESCE(new.product_total, new.subtotal, 0), COALESCE(new.delivery_cash, 0))
  ON CONFLICT (biolink_order_id) DO UPDATE
    SET payment_status    = EXCLUDED.payment_status,
        payment_method    = EXCLUDED.payment_method,
        payment_reference = EXCLUDED.payment_reference,
        recipient_name    = EXCLUDED.recipient_name,
        recipient_phone   = EXCLUDED.recipient_phone,
        lat               = COALESCE(EXCLUDED.lat, app_sugu.orders.lat),
        lng               = COALESCE(EXCLUDED.lng, app_sugu.orders.lng),
        product_total     = EXCLUDED.product_total,
        delivery_cash     = EXCLUDED.delivery_cash;

  RETURN new;
END;
$$;

-- Backfill : les commandes déjà miroirées récupèrent leur référence et leur
-- statut produits. Si Biolink 060 n'a pas encore backfillé `payment_status`,
-- une référence COD non `CASH-REMITTED-…` prouve le règlement en ligne.
UPDATE app_sugu.orders o
SET payment_reference = b.payment_reference,
    payment_status = CASE
      WHEN b.payment_status = 'cash_on_delivery_paid_online'
        OR (
          COALESCE(b.payment_method, o.payment_method) = 'cash_on_delivery'
          AND b.payment_reference NOT LIKE 'CASH-REMITTED-%'
        )
        THEN 'cash_on_delivery_paid_online'
      ELSE o.payment_status
    END
FROM app_biolink.orders b
WHERE o.biolink_order_id = b.id
  AND b.payment_reference IS NOT NULL
  AND (
    o.payment_reference IS DISTINCT FROM b.payment_reference
    OR (
      (
        b.payment_status = 'cash_on_delivery_paid_online'
        OR (
          COALESCE(b.payment_method, o.payment_method) = 'cash_on_delivery'
          AND b.payment_reference NOT LIKE 'CASH-REMITTED-%'
        )
      )
      AND o.payment_status IS DISTINCT FROM 'cash_on_delivery_paid_online'
    )
  );

NOTIFY pgrst, 'reload schema';
