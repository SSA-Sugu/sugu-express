-- ============================================================
-- SUGU EXPRESS — Migration 001 : schéma app_sugu + sync Biolink
-- Projet Supabase PARTAGÉ avec Biolink (même base bfchop).
--   · Biolink vit dans le schéma `app_biolink`.
--   · Sugu Express vit dans le schéma `app_sugu`.
--   · Un seul auth.users → un seul compte lié entre les deux apps.
--
-- CONVENTION DE NOMMAGE (verrouillée) :
--   · `merchant`   = le client de la société de livraison (boutique Biolink).
--   · `recipient`  = la personne qui reçoit le colis et paie la livraison.
--   Ces deux notions ne sont JAMAIS fusionnées en un seul "client".
-- ============================================================

CREATE SCHEMA IF NOT EXISTS app_sugu;

-- ------------------------------------------------------------
-- 1. Merchants (miroir des boutiques Biolink)
--    biolink_store_id == app_biolink.profiles.id == auth.uid()
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_sugu.merchants (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  biolink_store_id UUID NOT NULL UNIQUE REFERENCES app_biolink.profiles(id) ON DELETE CASCADE,
  name             TEXT NOT NULL,
  contact          TEXT,
  status           TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  lat              DOUBLE PRECISION,
  lng              DOUBLE PRECISION,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ------------------------------------------------------------
-- 2. Sociétés de livraison
--    lat/lng = emplacement enregistré (sert au calcul de distance).
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_sugu.delivery_companies (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id              UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  name                  TEXT NOT NULL,
  contact               TEXT,
  lat                   DOUBLE PRECISION,
  lng                   DOUBLE PRECISION,
  per_km_rate           NUMERIC(12,2) NOT NULL DEFAULT 300 CHECK (per_km_rate >= 0),
  min_fee               NUMERIC(12,2) NOT NULL DEFAULT 1000 CHECK (min_fee >= 0),
  monthly_invoice_total NUMERIC(12,2) NOT NULL DEFAULT 0,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ------------------------------------------------------------
-- 3. Employés d'une société de livraison
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_sugu.delivery_employees (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id           UUID NOT NULL REFERENCES app_sugu.delivery_companies(id) ON DELETE CASCADE,
  name                 TEXT NOT NULL,
  contact              TEXT,
  deliveries_completed INTEGER NOT NULL DEFAULT 0 CHECK (deliveries_completed >= 0),
  created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ------------------------------------------------------------
-- 4. Commandes synchronisées depuis Biolink
--    biolink_order_id est UNIQUE → la sync par trigger est idempotente.
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_sugu.orders (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  biolink_order_id UUID NOT NULL UNIQUE REFERENCES app_biolink.orders(id) ON DELETE CASCADE,
  merchant_id      UUID NOT NULL REFERENCES app_sugu.merchants(id) ON DELETE CASCADE,
  recipient_name   TEXT NOT NULL,
  recipient_phone  TEXT NOT NULL,
  lat              DOUBLE PRECISION,
  lng              DOUBLE PRECISION,
  fulfillment_type TEXT NOT NULL DEFAULT 'delivery' CHECK (fulfillment_type IN ('delivery','pickup')),
  payment_status   TEXT NOT NULL DEFAULT 'paid',
  synced_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ------------------------------------------------------------
-- 5. Livraisons (cycle de vie)
--    status : requested → pending_company_confirm → assigned → delivered → closed
--    · `requested`             = pas encore de société (ou revenu à vide après expiration).
--    · `pending_company_confirm`= société choisie, fenêtre de confirmation en cours.
--    · `assigned`              = société confirmée + employé affecté.
--    · `delivered`             = employé a marqué "Livré" (frais encaissés en espèces).
--    · `closed`                = finalisé / facturé.
-- ------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE app_sugu.delivery_status AS ENUM
    ('requested','pending_company_confirm','assigned','delivered','closed');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS app_sugu.deliveries (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id             UUID NOT NULL REFERENCES app_sugu.orders(id) ON DELETE CASCADE,
  distance_km          NUMERIC(10,3),
  computed_fee         NUMERIC(12,2),
  delivery_company_id  UUID REFERENCES app_sugu.delivery_companies(id) ON DELETE SET NULL,
  delivery_employee_id UUID REFERENCES app_sugu.delivery_employees(id) ON DELETE SET NULL,
  status               app_sugu.delivery_status NOT NULL DEFAULT 'requested',
  requested_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  confirm_deadline     TIMESTAMPTZ,
  confirmed_at         TIMESTAMPTZ,
  delivered_at         TIMESTAMPTZ
);

-- Une seule livraison ACTIVE par commande (requested/pending/assigned).
CREATE UNIQUE INDEX IF NOT EXISTS uq_deliveries_active_per_order
  ON app_sugu.deliveries(order_id)
  WHERE status IN ('requested','pending_company_confirm','assigned');

-- ------------------------------------------------------------
-- 6. Comptes (mapping auth.users → persona)
-- ------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE app_sugu.persona_role AS ENUM ('merchant','company','employee','org');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS app_sugu.accounts (
  id          UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  role        app_sugu.persona_role NOT NULL,
  merchant_id UUID REFERENCES app_sugu.merchants(id) ON DELETE CASCADE,
  company_id  UUID REFERENCES app_sugu.delivery_companies(id) ON DELETE CASCADE,
  employee_id UUID REFERENCES app_sugu.delivery_employees(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT accounts_single_target CHECK (
    (role = 'merchant' AND merchant_id IS NOT NULL) OR
    (role = 'company'  AND company_id  IS NOT NULL) OR
    (role = 'employee' AND employee_id IS NOT NULL) OR
    (role = 'org')
  )
);

-- ------------------------------------------------------------
-- 7. Réglages plateforme (fenêtre de confirmation, frais plateforme)
--    Une seule ligne (id = 1).
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_sugu.platform_settings (
  id                       INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  confirm_window_minutes   INTEGER NOT NULL DEFAULT 5 CHECK (confirm_window_minutes > 0),
  platform_fee_per_delivery NUMERIC(12,2) NOT NULL DEFAULT 100
);
INSERT INTO app_sugu.platform_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- ------------------------------------------------------------
-- 8. Chat marchand ↔ employé
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_sugu.express_conversations (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  merchant_id UUID NOT NULL REFERENCES app_sugu.merchants(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES app_sugu.delivery_employees(id) ON DELETE CASCADE,
  delivery_id UUID REFERENCES app_sugu.deliveries(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (merchant_id, employee_id, delivery_id)
);

DO $$ BEGIN
  CREATE TYPE app_sugu.express_sender AS ENUM ('merchant','employee');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS app_sugu.express_messages (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES app_sugu.express_conversations(id) ON DELETE CASCADE,
  sender_role     app_sugu.express_sender NOT NULL,
  content         TEXT NOT NULL CHECK (length(content) > 0),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ------------------------------------------------------------
-- 9. Index
-- ------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_orders_merchant        ON app_sugu.orders(merchant_id);
CREATE INDEX IF NOT EXISTS idx_deliveries_order       ON app_sugu.deliveries(order_id);
CREATE INDEX IF NOT EXISTS idx_deliveries_company     ON app_sugu.deliveries(delivery_company_id, status);
CREATE INDEX IF NOT EXISTS idx_deliveries_employee    ON app_sugu.deliveries(delivery_employee_id, status);
CREATE INDEX IF NOT EXISTS idx_employees_company      ON app_sugu.delivery_employees(company_id);
CREATE INDEX IF NOT EXISTS idx_messages_conversation  ON app_sugu.express_messages(conversation_id, created_at);

-- ------------------------------------------------------------
-- 10. Helpers : distance haversine + compte courant
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_sugu.haversine_km(
  lat1 DOUBLE PRECISION, lng1 DOUBLE PRECISION,
  lat2 DOUBLE PRECISION, lng2 DOUBLE PRECISION
) RETURNS NUMERIC LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN lat1 IS NULL OR lng1 IS NULL OR lat2 IS NULL OR lng2 IS NULL THEN NULL
    ELSE (
      6371 * 2 * asin(
        sqrt(
          power(sin(radians(lat2 - lat1) / 2), 2) +
          cos(radians(lat1)) * cos(radians(lat2)) *
          power(sin(radians(lng2 - lng1) / 2), 2)
        )
      )
    )::numeric
  END;
$$;

-- Compte Sugu de l'utilisateur connecté (SECURITY DEFINER pour la RLS).
CREATE OR REPLACE FUNCTION app_sugu.my_account()
RETURNS app_sugu.accounts
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = app_sugu
AS $$
  SELECT * FROM app_sugu.accounts WHERE id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION app_sugu.my_role()
RETURNS app_sugu.persona_role
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = app_sugu
AS $$
  SELECT role FROM app_sugu.accounts WHERE id = auth.uid();
$$;

-- ------------------------------------------------------------
-- 11. TRIGGER DE SYNCHRONISATION BIOLINK → SUGU EXPRESS
--     Même mécanisme que `notify_payment_received` de Biolink :
--     un trigger sur app_biolink.orders. Ici, quand une commande
--     devient 'paid' ET 'delivery', on l'upsert dans app_sugu.orders.
--     Idempotent via la contrainte UNIQUE sur biolink_order_id.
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

  -- Assure l'existence du merchant (miroir de la boutique Biolink).
  SELECT id INTO v_merchant_id FROM app_sugu.merchants WHERE biolink_store_id = new.store_id;
  IF v_merchant_id IS NULL THEN
    SELECT business_name, whatsapp_number INTO v_store
      FROM app_biolink.profiles WHERE id = new.store_id;
    INSERT INTO app_sugu.merchants (biolink_store_id, name, contact, status)
    VALUES (new.store_id, COALESCE(v_store.business_name, 'Boutique'), COALESCE(v_store.whatsapp_number, ''), 'active')
    RETURNING id INTO v_merchant_id;
  END IF;

  SELECT name, phone INTO v_customer FROM app_biolink.customers WHERE id = new.customer_id;
  SELECT gps_lat, gps_lng INTO v_address FROM app_biolink.addresses WHERE id = new.delivery_address_id;

  INSERT INTO app_sugu.orders
    (biolink_order_id, merchant_id, recipient_name, recipient_phone, lat, lng, fulfillment_type, payment_status)
  VALUES
    (new.id, v_merchant_id, COALESCE(v_customer.name, ''), COALESCE(v_customer.phone, ''),
     v_address.gps_lat, v_address.gps_lng, 'delivery', 'paid')
  ON CONFLICT (biolink_order_id) DO UPDATE
    SET payment_status = EXCLUDED.payment_status;

  RETURN new;
END;
$$;

DROP TRIGGER IF EXISTS trg_sugu_sync_delivery_order ON app_biolink.orders;
CREATE TRIGGER trg_sugu_sync_delivery_order
  AFTER INSERT OR UPDATE ON app_biolink.orders
  FOR EACH ROW EXECUTE FUNCTION app_biolink.sugu_sync_delivery_order();

-- ------------------------------------------------------------
-- 12. Accrual de la facturation plateforme (100 XOF / livraison livrée)
--     Quand une livraison passe à 'delivered', on ajoute les frais
--     plateforme au total mensuel de la société + on incrémente le
--     compteur de l'employé. Tenu à jour par trigger (pas de passerelle
--     de paiement — simple cumul, conformément au cahier des charges).
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_sugu.on_delivery_delivered()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = app_sugu AS $$
DECLARE
  v_fee NUMERIC;
BEGIN
  IF new.status = 'delivered' AND old.status IS DISTINCT FROM 'delivered' THEN
    SELECT platform_fee_per_delivery INTO v_fee FROM app_sugu.platform_settings WHERE id = 1;

    IF new.delivery_company_id IS NOT NULL THEN
      UPDATE app_sugu.delivery_companies
      SET monthly_invoice_total = monthly_invoice_total + COALESCE(v_fee, 100)
      WHERE id = new.delivery_company_id;
    END IF;

    IF new.delivery_employee_id IS NOT NULL THEN
      UPDATE app_sugu.delivery_employees
      SET deliveries_completed = deliveries_completed + 1
      WHERE id = new.delivery_employee_id;
    END IF;

    new.delivered_at := now();
  END IF;
  RETURN new;
END;
$$;

DROP TRIGGER IF EXISTS trg_on_delivery_delivered ON app_sugu.deliveries;
CREATE TRIGGER trg_on_delivery_delivered
  BEFORE UPDATE ON app_sugu.deliveries
  FOR EACH ROW EXECUTE FUNCTION app_sugu.on_delivery_delivered();

-- ------------------------------------------------------------
-- 13. Row Level Security
--     Modèle hérité de Biolink : les écritures passent par les Server
--     Actions en service-role. On ajoute ici des politiques de lecture
--     scopées par persona via les helpers my_account()/my_role().
-- ------------------------------------------------------------
ALTER TABLE app_sugu.merchants              ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_sugu.delivery_companies     ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_sugu.delivery_employees     ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_sugu.orders                 ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_sugu.deliveries             ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_sugu.accounts               ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_sugu.platform_settings      ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_sugu.express_conversations  ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_sugu.express_messages       ENABLE ROW LEVEL SECURITY;

-- Annuaire sociétés/employés : lisible par tout utilisateur connecté de la plateforme.
CREATE POLICY "platform_users_read_companies"
  ON app_sugu.delivery_companies FOR SELECT
  USING (app_sugu.my_role() IS NOT NULL);

CREATE POLICY "platform_users_read_employees"
  ON app_sugu.delivery_employees FOR SELECT
  USING (app_sugu.my_role() IS NOT NULL);

-- Le merchant lit son propre miroir et ses commandes/livraisons.
CREATE POLICY "merchant_reads_own"
  ON app_sugu.merchants FOR SELECT
  USING (biolink_store_id = auth.uid());

CREATE POLICY "merchant_reads_own_orders"
  ON app_sugu.orders FOR SELECT
  USING (merchant_id IN (SELECT id FROM app_sugu.merchants WHERE biolink_store_id = auth.uid()));

CREATE POLICY "merchant_reads_own_deliveries"
  ON app_sugu.deliveries FOR SELECT
  USING (order_id IN (
    SELECT o.id FROM app_sugu.orders o
    JOIN app_sugu.merchants m ON m.id = o.merchant_id
    WHERE m.biolink_store_id = auth.uid()
  ));

-- La société et ses employés lisent leurs livraisons.
CREATE POLICY "company_reads_own_deliveries"
  ON app_sugu.deliveries FOR SELECT
  USING (
    delivery_company_id IN (SELECT company_id FROM app_sugu.accounts WHERE id = auth.uid())
    OR delivery_employee_id IN (
      SELECT e.id FROM app_sugu.delivery_employees e
      WHERE e.company_id IN (SELECT company_id FROM app_sugu.accounts WHERE id = auth.uid())
    )
  );

CREATE POLICY "employee_reads_assigned_deliveries"
  ON app_sugu.deliveries FOR SELECT
  USING (delivery_employee_id IN (SELECT employee_id FROM app_sugu.accounts WHERE id = auth.uid()));

-- Chat : lecture/écriture pour les deux parties de la conversation.
CREATE POLICY "chat_members_read"
  ON app_sugu.express_conversations FOR SELECT
  USING (
    merchant_id IN (SELECT merchant_id FROM app_sugu.accounts WHERE id = auth.uid())
    OR employee_id IN (SELECT employee_id FROM app_sugu.accounts WHERE id = auth.uid())
  );

CREATE POLICY "chat_members_read_messages"
  ON app_sugu.express_messages FOR SELECT
  USING (conversation_id IN (
    SELECT c.id FROM app_sugu.express_conversations c
    WHERE c.merchant_id IN (SELECT merchant_id FROM app_sugu.accounts WHERE id = auth.uid())
       OR c.employee_id IN (SELECT employee_id FROM app_sugu.accounts WHERE id = auth.uid())
  ));

CREATE POLICY "chat_members_send_messages"
  ON app_sugu.express_messages FOR INSERT
  WITH CHECK (conversation_id IN (
    SELECT c.id FROM app_sugu.express_conversations c
    WHERE c.merchant_id IN (SELECT merchant_id FROM app_sugu.accounts WHERE id = auth.uid())
       OR c.employee_id IN (SELECT employee_id FROM app_sugu.accounts WHERE id = auth.uid())
  ));

-- ------------------------------------------------------------
-- 14. Grants PostgREST
--     anon : lecture d'annuaire uniquement (la sync/écriture passe
--     par service_role). authenticated + service_role : complet.
-- ------------------------------------------------------------
GRANT USAGE ON SCHEMA app_sugu TO anon, authenticated, service_role;
-- authenticator : rôle de connexion de PostgREST (indispensable au cache).
GRANT USAGE ON SCHEMA app_sugu TO authenticator;
GRANT SELECT ON app_sugu.delivery_companies, app_sugu.delivery_employees TO authenticator;
-- supabase_realtime : n'existe pas sur tous les projets (self-hosted), d'où le bloc DO.
DO $$ BEGIN
  GRANT USAGE ON SCHEMA app_sugu TO supabase_realtime;
EXCEPTION WHEN undefined_object THEN NULL; END $$;
GRANT ALL ON ALL TABLES IN SCHEMA app_sugu TO authenticated, service_role;
GRANT SELECT ON app_sugu.delivery_companies, app_sugu.delivery_employees TO anon;
GRANT ALL ON ALL SEQUENCES IN SCHEMA app_sugu TO authenticated, service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA app_sugu TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA app_sugu GRANT ALL ON TABLES TO authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA app_sugu GRANT SELECT ON TABLES TO anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA app_sugu GRANT ALL ON SEQUENCES TO authenticated, service_role;

-- ------------------------------------------------------------
-- 15. Exposition du schéma par l'API Supabase (PostgREST).
--     Supabase Cloud limite les schémas exposés à la liste
--     pgrst.db_schemas (réglage du rôle authenticator) : on y
--     ajoute app_sugu SANS écraser l'existant (app_biolink…),
--     lu depuis pg_db_role_setting, pas depuis la session.
-- ------------------------------------------------------------
DO $$
DECLARE
  v_cfg  TEXT;
  v_list TEXT;
BEGIN
  SELECT c.cfg
    INTO v_cfg
  FROM pg_catalog.pg_db_role_setting rs,
       LATERAL unnest(rs.setconfig) AS c(cfg)
  WHERE c.cfg LIKE 'pgrst.db_schemas=%'
  LIMIT 1;

  IF v_cfg IS NOT NULL THEN
    v_list := substring(v_cfg FROM length('pgrst.db_schemas=') + 1);
    IF position('app_sugu' IN v_list) = 0 THEN
      v_list := v_list || ', app_sugu';
      EXECUTE format('ALTER ROLE authenticator SET pgrst.db_schemas = %L', v_list);
    END IF;
  ELSE
    -- Aucun réglage trouvé : on part de ce qui est déjà exposé
    -- (app_biolink fonctionne) pour ne rien casser.
    EXECUTE 'ALTER ROLE authenticator SET pgrst.db_schemas = ''public, graphql_public, app_biolink, app_sugu''';
  END IF;
END $$;

-- Rechargement de la config puis du cache de schémas de PostgREST.
-- Sans ces NOTIFY, l'API répond « Invalid schema: app_sugu ».
NOTIFY pgrst, 'reload config';
NOTIFY pgrst, 'reload schema';
