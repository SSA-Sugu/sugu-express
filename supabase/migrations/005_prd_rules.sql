-- ============================================================
-- SUGU EXPRESS — Migration 005 : règles métier du PRD
-- Aligne le schéma `app_sugu` sur le PRD (Sugu Express) :
--   · Tarification client par paliers de distance (FR-05/06, BR-02, D-01/02)
--     — remplace le devis par société (per_km_rate × distance).
--   · Éligibilité géographique Ouagadougou/Saaba (FR-04, BR-03).
--   · Approbation/suspension de société par Sugu (W-01, FR-02).
--   · Zones de couverture + matching des deux extrémités (FR-03/07, BR-04).
--   · Dispatch séquentiel classé, offres à fenêtre de 2 min (W-03, FR-08, BR-05).
--   · Livraison confirmée par OTP + état de libération du paiement (W-05, FR-12/13, BR-09/10).
--   · Incidents typés, retour marchand, résolution Support (W-06, FR-15, BR-12/13).
--   · Rapprochement des espèces (W-07, FR-14, BR-14).
--   · Notation optionnelle du coursier (FR-16).
--   · Rôle Support (persona) + matrice de permissions (permission matrix PRD).
--
-- ADDITIF et rétro-compatible : colonnes avec DEFAULT, nouvelles tables,
-- nouvelles valeurs d'enum ajoutées dans des blocs DO isolés. Aucune donnée
-- existante modifiée, aucune écriture hors app_sugu (app_biolink intact).
--
-- NB OTP : la VALEUR de l'OTP n'est jamais stockée dans app_sugu. Sugu la
-- génère à la commande et la vérifie ; app_sugu ne conserve que la trace
-- d'audit (otp_verified_at, tentatives, état de libération). (BR-10, privacy)
--
-- NB enum : ALTER TYPE ... ADD VALUE ne peut pas être « utilisé » dans la
-- même transaction. On ajoute les valeurs dans des blocs DO isolés et on
-- n'y fait AUCUNE référence runtime (contrainte/défaut/insert) ci-dessous.
-- ============================================================

-- ------------------------------------------------------------
-- 1.1 Réglages plateforme : fenêtre d'offre (2 min) + distance max
-- ------------------------------------------------------------
ALTER TABLE app_sugu.platform_settings
  ADD COLUMN IF NOT EXISTS offer_window_minutes INTEGER NOT NULL DEFAULT 2
    CHECK (offer_window_minutes > 0);

ALTER TABLE app_sugu.platform_settings
  ADD COLUMN IF NOT EXISTS max_distance_km NUMERIC(10,3) NOT NULL DEFAULT 17.5
    CHECK (max_distance_km > 0);

-- Les frais client sont désormais des paliers fixes (FR-06) ; la colonne
-- existante `confirm_window_minutes` est conservée (rétro-compat) mais n'est
-- plus la source de la fenêtre de dispatch (c'est `offer_window_minutes`).
-- `delivery_companies.per_km_rate` / `min_fee` sont DÉPRÉCIÉS : conservés pour
-- ne pas casser les lignes existantes, mais plus lus pour le prix client.

-- ------------------------------------------------------------
-- 1.2 Approbation / suspension de société (FR-02, W-01)
-- ------------------------------------------------------------
ALTER TABLE app_sugu.delivery_companies
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','approved','suspended'));

ALTER TABLE app_sugu.delivery_companies
  ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;

ALTER TABLE app_sugu.delivery_companies
  ADD COLUMN IF NOT EXISTS suspended_at TIMESTAMPTZ;

-- Les sociétés existantes (créées avant le contrôle d'éligibilité) sont
-- considérées comme déjà approuvées pour ne pas casser le dispatch en place.
UPDATE app_sugu.delivery_companies
  SET status = 'approved', approved_at = COALESCE(approved_at, created_at, now())
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_companies_status
  ON app_sugu.delivery_companies(status) WHERE status = 'approved';

-- ------------------------------------------------------------
-- 1.3 Zones de couverture (FR-03/07, BR-04) — bbox, sans PostGIS
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_sugu.company_service_zones (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES app_sugu.delivery_companies(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  min_lat    DOUBLE PRECISION NOT NULL,
  min_lng    DOUBLE PRECISION NOT NULL,
  max_lat    DOUBLE PRECISION NOT NULL,
  max_lng    DOUBLE PRECISION NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT zone_bbox_valid CHECK (min_lat <= max_lat AND min_lng <= max_lng)
);

CREATE INDEX IF NOT EXISTS idx_service_zones_company
  ON app_sugu.company_service_zones(company_id);

-- ------------------------------------------------------------
-- 1.4 Helpers géographiques + paliers tarifaires (FR-04/05/06, BR-02/03)
-- ------------------------------------------------------------

-- Point dans une bbox (utilisé pour les zones de couverture).
CREATE OR REPLACE FUNCTION app_sugu.point_in_bbox(
  lat DOUBLE PRECISION, lng DOUBLE PRECISION,
  min_lat DOUBLE PRECISION, min_lng DOUBLE PRECISION,
  max_lat DOUBLE PRECISION, max_lng DOUBLE PRECISION
) RETURNS BOOLEAN LANGUAGE sql IMMUTABLE AS $$
  SELECT lat IS NOT NULL AND lng IS NOT NULL
     AND lat BETWEEN min_lat AND max_lat
     AND lng BETWEEN min_lng AND max_lng;
$$;

-- Périmètre Ouagadougou + Saaba (constante configurable côté applicatif).
CREATE OR REPLACE FUNCTION app_sugu.in_service_area(
  lat DOUBLE PRECISION, lng DOUBLE PRECISION
) RETURNS BOOLEAN LANGUAGE sql IMMUTABLE AS $$
  SELECT app_sugu.point_in_bbox(lat, lng, 12.20, -1.75, 12.55, -1.25);
$$;

-- Une société couvre-t-elle un point via l'une de ses zones ?
CREATE OR REPLACE FUNCTION app_sugu.company_covers(
  p_company_id UUID, lat DOUBLE PRECISION, lng DOUBLE PRECISION
) RETURNS BOOLEAN LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1 FROM app_sugu.company_service_zones z
    WHERE z.company_id = p_company_id
      AND app_sugu.point_in_bbox(lat, lng, z.min_lat, z.min_lng, z.max_lat, z.max_lng)
  );
$$;

-- Paliers tarifaires client (FR-06, D-02) — sélection sur distance NON arrondie.
--   0 ≤ d < 8      → 1000 FCFA
--   8 ≤ d < 13     → 1500 FCFA
--   13 ≤ d ≤ 17.5  → 2000 FCFA
--   d > 17.5       → NULL (livraison indisponible)
CREATE OR REPLACE FUNCTION app_sugu.delivery_fee_for(
  distance_km NUMERIC
) RETURNS NUMERIC LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN distance_km IS NULL THEN NULL
    WHEN distance_km < 0 THEN NULL
    WHEN distance_km < 8 THEN 1000
    WHEN distance_km < 13 THEN 1500
    WHEN distance_km <= 17.5 THEN 2000
    ELSE NULL
  END;
$$;

-- ------------------------------------------------------------
-- 1.5 Machine à états : nouvelles valeurs de statut (FR-11, W-03/05/06)
--      Ajout dans des blocs DO isolés ; AUCUNE référence runtime ci-dessous.
-- ------------------------------------------------------------
DO $$ BEGIN
  ALTER TYPE app_sugu.delivery_status ADD VALUE IF NOT EXISTS 'no_capacity';
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TYPE app_sugu.delivery_status ADD VALUE IF NOT EXISTS 'otp_pending_support';
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TYPE app_sugu.delivery_status ADD VALUE IF NOT EXISTS 'returned';
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TYPE app_sugu.delivery_status ADD VALUE IF NOT EXISTS 'incident';
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ------------------------------------------------------------
-- 1.6 Offres de dispatch séquentiel (FR-08, BR-05, D-03)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_sugu.delivery_offers (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  delivery_id  UUID NOT NULL REFERENCES app_sugu.deliveries(id) ON DELETE CASCADE,
  company_id   UUID NOT NULL REFERENCES app_sugu.delivery_companies(id) ON DELETE CASCADE,
  rank         INTEGER NOT NULL,
  score        NUMERIC(6,4),
  offered_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at   TIMESTAMPTZ NOT NULL,
  response     TEXT NOT NULL DEFAULT 'pending'
                 CHECK (response IN ('pending','accepted','refused','expired')),
  responded_at TIMESTAMPTZ,
  UNIQUE (delivery_id, company_id)
);

CREATE INDEX IF NOT EXISTS idx_offers_delivery_rank
  ON app_sugu.delivery_offers(delivery_id, rank);

-- Une seule offre ACTIVE (en attente) par livraison à la fois.
CREATE UNIQUE INDEX IF NOT EXISTS uq_offers_active_per_delivery
  ON app_sugu.delivery_offers(delivery_id)
  WHERE response = 'pending';

-- ------------------------------------------------------------
-- 1.7 OTP + libération du paiement produit (FR-12/13, BR-09/10, D-05)
-- ------------------------------------------------------------
ALTER TABLE app_sugu.deliveries
  ADD COLUMN IF NOT EXISTS otp_verified_at TIMESTAMPTZ;

ALTER TABLE app_sugu.deliveries
  ADD COLUMN IF NOT EXISTS otp_attempts INTEGER NOT NULL DEFAULT 0
    CHECK (otp_attempts >= 0);

ALTER TABLE app_sugu.deliveries
  ADD COLUMN IF NOT EXISTS otp_locked_until TIMESTAMPTZ;

ALTER TABLE app_sugu.deliveries
  ADD COLUMN IF NOT EXISTS payment_release_state TEXT NOT NULL DEFAULT 'held'
    CHECK (payment_release_state IN ('held','released','blocked'));

ALTER TABLE app_sugu.deliveries
  ADD COLUMN IF NOT EXISTS cash_collected BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE app_sugu.deliveries
  ADD COLUMN IF NOT EXISTS returned_at TIMESTAMPTZ;

-- ------------------------------------------------------------
-- 1.8 Incidents typés, retour marchand, résolution Support (FR-15, BR-12/13)
-- ------------------------------------------------------------
ALTER TABLE app_sugu.delivery_incidents
  ADD COLUMN IF NOT EXISTS type TEXT NOT NULL DEFAULT 'autre'
    CHECK (type IN (
      'client_injoignable','client_absent_refus','marchand_indisponible',
      'commande_incorrecte','otp_invalide','securite_vehicule','autre'
    ));

ALTER TABLE app_sugu.delivery_incidents
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open','returned_to_merchant','resolved'));

ALTER TABLE app_sugu.delivery_incidents
  ADD COLUMN IF NOT EXISTS resolved_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE app_sugu.delivery_incidents
  ADD COLUMN IF NOT EXISTS resolution_note TEXT;

ALTER TABLE app_sugu.delivery_incidents
  ADD COLUMN IF NOT EXISTS returned_at TIMESTAMPTZ;

ALTER TABLE app_sugu.delivery_incidents
  ADD COLUMN IF NOT EXISTS merchant_confirmed_at TIMESTAMPTZ;

-- `note` était NOT NULL ; pour un incident typé (ex. OTP invalide) sans texte
-- libre, on autorise une note vide en la rendant optionnelle (défaut '').
ALTER TABLE app_sugu.delivery_incidents
  ALTER COLUMN note DROP NOT NULL;

ALTER TABLE app_sugu.delivery_incidents
  ALTER COLUMN note SET DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_incidents_status
  ON app_sugu.delivery_incidents(status, created_at);

-- ------------------------------------------------------------
-- 1.9 Rapprochement des espèces (FR-14, BR-14)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_sugu.cash_reconciliations (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id         UUID NOT NULL REFERENCES app_sugu.delivery_companies(id) ON DELETE CASCADE,
  delivery_id        UUID REFERENCES app_sugu.deliveries(id) ON DELETE SET NULL,
  employee_id        UUID NOT NULL REFERENCES app_sugu.delivery_employees(id) ON DELETE CASCADE,
  expected_amount    NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (expected_amount >= 0),
  received_amount    NUMERIC(12,2) CHECK (received_amount >= 0),
  discrepancy_reason TEXT,
  status             TEXT NOT NULL DEFAULT 'due'
                       CHECK (status IN ('due','reconciled','discrepancy')),
  reconciled_by      UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  reconciled_at      TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_recon_company_employee
  ON app_sugu.cash_reconciliations(company_id, employee_id, status);

CREATE INDEX IF NOT EXISTS idx_recon_delivery
  ON app_sugu.cash_reconciliations(delivery_id);

-- ------------------------------------------------------------
-- 1.10 Notation optionnelle du coursier (FR-16)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_sugu.delivery_ratings (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  delivery_id UUID NOT NULL UNIQUE REFERENCES app_sugu.deliveries(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES app_sugu.delivery_employees(id) ON DELETE CASCADE,
  rating      INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment     TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ratings_employee
  ON app_sugu.delivery_ratings(employee_id, created_at);

-- ------------------------------------------------------------
-- 1.11 Rôle Support (persona) — permission matrix PRD
--      IMPORTANT : en PostgreSQL, une nouvelle valeur d'enum ajoutée par
--      ALTER TYPE ... ADD VALUE ne peut pas être référencée ou évaluée dans
--      la même transaction (erreur 55P04: unsafe use of new value).
--      
--      Pour garantir que la migration s'exécute dans une seule transaction :
--      1. La valeur 'support' est ajoutée dans un bloc isolé ;
--      2. La contrainte accounts_single_target utilise (role::text = ...)
--         ce qui compare sous forme de TEXT et évite d'évaluer l'enum dans
--         le moteur de types pendant la même transaction ;
--      3. Les politiques RLS comparent (app_sugu.my_role()::text IN (...))
--         pour la même raison.
-- ------------------------------------------------------------
DO $$ BEGIN
  ALTER TYPE app_sugu.persona_role ADD VALUE IF NOT EXISTS 'support';
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE app_sugu.accounts
  DROP CONSTRAINT IF EXISTS accounts_single_target;

ALTER TABLE app_sugu.accounts
  ADD CONSTRAINT accounts_single_target CHECK (
    (role::text = 'merchant' AND merchant_id IS NOT NULL) OR
    (role::text = 'company'  AND company_id  IS NOT NULL) OR
    (role::text = 'employee' AND employee_id IS NOT NULL) OR
    (role::text NOT IN ('merchant','company','employee'))
  );

-- ------------------------------------------------------------
-- 1.12 RLS + grants sur les nouvelles tables
-- ------------------------------------------------------------
ALTER TABLE app_sugu.company_service_zones ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_sugu.delivery_offers       ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_sugu.cash_reconciliations  ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_sugu.delivery_ratings      ENABLE ROW LEVEL SECURITY;

-- Zones : toute société approuvée est potentiellement candidate au dispatch,
-- mais une société ne GÈRE que ses propres zones. Lecture plateforme (annuaire)
-- + écriture scopée côté service-role (défense en profondeur).
DROP POLICY IF EXISTS "platform_users_read_service_zones" ON app_sugu.company_service_zones;
CREATE POLICY "platform_users_read_service_zones"
  ON app_sugu.company_service_zones FOR SELECT
  USING (app_sugu.my_role() IS NOT NULL);

DROP POLICY IF EXISTS "company_reads_own_service_zones" ON app_sugu.company_service_zones;
CREATE POLICY "company_reads_own_service_zones"
  ON app_sugu.company_service_zones FOR SELECT
  USING (company_id IN (SELECT company_id FROM app_sugu.accounts WHERE id = auth.uid()));

-- Offres : une société ne voit que les offres qui lui sont adressées.
DROP POLICY IF EXISTS "company_reads_own_offers" ON app_sugu.delivery_offers;
CREATE POLICY "company_reads_own_offers"
  ON app_sugu.delivery_offers FOR SELECT
  USING (company_id IN (SELECT company_id FROM app_sugu.accounts WHERE id = auth.uid()));

DROP POLICY IF EXISTS "support_reads_all_offers" ON app_sugu.delivery_offers;
CREATE POLICY "support_reads_all_offers"
  ON app_sugu.delivery_offers FOR SELECT
  USING (app_sugu.my_role()::text IN ('org','support'));

-- Rapprochement espèces : société gestionnaire uniquement (+ support en lecture).
DROP POLICY IF EXISTS "company_reads_own_reconciliations" ON app_sugu.cash_reconciliations;
CREATE POLICY "company_reads_own_reconciliations"
  ON app_sugu.cash_reconciliations FOR SELECT
  USING (company_id IN (SELECT company_id FROM app_sugu.accounts WHERE id = auth.uid()));

DROP POLICY IF EXISTS "support_reads_all_reconciliations" ON app_sugu.cash_reconciliations;
CREATE POLICY "support_reads_all_reconciliations"
  ON app_sugu.cash_reconciliations FOR SELECT
  USING (app_sugu.my_role()::text IN ('org','support'));

-- Notations : société gestionnaire et coursier concerné (+ support en lecture).
DROP POLICY IF EXISTS "company_reads_own_ratings" ON app_sugu.delivery_ratings;
CREATE POLICY "company_reads_own_ratings"
  ON app_sugu.delivery_ratings FOR SELECT
  USING (
    employee_id IN (
      SELECT e.id FROM app_sugu.delivery_employees e
      WHERE e.company_id IN (SELECT company_id FROM app_sugu.accounts WHERE id = auth.uid())
    )
  );

DROP POLICY IF EXISTS "employee_reads_own_ratings" ON app_sugu.delivery_ratings;
CREATE POLICY "employee_reads_own_ratings"
  ON app_sugu.delivery_ratings FOR SELECT
  USING (employee_id IN (SELECT employee_id FROM app_sugu.accounts WHERE id = auth.uid()));

DROP POLICY IF EXISTS "support_reads_all_ratings" ON app_sugu.delivery_ratings;
CREATE POLICY "support_reads_all_ratings"
  ON app_sugu.delivery_ratings FOR SELECT
  USING (app_sugu.my_role()::text IN ('org','support'));

-- Incidents : le Support lit/résout TOUT incident (permission matrix).
DROP POLICY IF EXISTS "support_reads_all_incidents" ON app_sugu.delivery_incidents;
CREATE POLICY "support_reads_all_incidents"
  ON app_sugu.delivery_incidents FOR SELECT
  USING (app_sugu.my_role()::text IN ('org','support'));

DROP POLICY IF EXISTS "support_updates_all_incidents" ON app_sugu.delivery_incidents;
CREATE POLICY "support_updates_all_incidents"
  ON app_sugu.delivery_incidents FOR UPDATE
  USING (app_sugu.my_role()::text IN ('org','support'));

-- Grants PostgREST (mêmes rôles que le reste du schéma).
GRANT ALL ON app_sugu.company_service_zones TO authenticated, service_role;
GRANT ALL ON app_sugu.delivery_offers       TO authenticated, service_role;
GRANT ALL ON app_sugu.cash_reconciliations  TO authenticated, service_role;
GRANT ALL ON app_sugu.delivery_ratings      TO authenticated, service_role;

GRANT EXECUTE ON FUNCTION app_sugu.point_in_bbox TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION app_sugu.in_service_area TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION app_sugu.company_covers TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION app_sugu.delivery_fee_for TO anon, authenticated, service_role;

-- ------------------------------------------------------------
-- 1.13 Rechargement du cache de schéma PostgREST (convention projet).
--      Le schéma app_sugu est déjà exposé (migration 001) : reload schema suffit.
-- ------------------------------------------------------------
NOTIFY pgrst, 'reload schema';
