-- ============================================================
-- SUGU EXPRESS — Migration 011 : suivi espèces marchand (COD)
--
-- Prise en charge explicite du paiement à la livraison ("Demander une livraison") :
--   · Les fonds produits ne sont PAS en séquestre chez Sugu : le coursier encaisse
--     le montant des produits auprès du client en espèces.
--   · Traçabilité dédiée : distinction nette entre les frais de livraison
--     dus à la société de livraison (`cash_reconciliations`) et le montant des
--     produits à remettre au marchand (`merchant_cash_settlements`).
--   · Confirmation auditable de la remise de ces fonds au marchand.
-- ============================================================

-- 1. Mode de paiement sur la commande Sugu
ALTER TABLE app_sugu.orders
  ADD COLUMN IF NOT EXISTS payment_method TEXT NOT NULL DEFAULT 'online';

-- 2. Colonnes de suivi d'espèces marchand sur la livraison
ALTER TABLE app_sugu.deliveries
  ADD COLUMN IF NOT EXISTS merchant_cash_amount NUMERIC(12,2) NOT NULL DEFAULT 0
    CHECK (merchant_cash_amount >= 0);

ALTER TABLE app_sugu.deliveries
  ADD COLUMN IF NOT EXISTS merchant_cash_collected BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE app_sugu.deliveries
  ADD COLUMN IF NOT EXISTS merchant_cash_remitted_at TIMESTAMPTZ;

ALTER TABLE app_sugu.deliveries
  ADD COLUMN IF NOT EXISTS merchant_cash_remitted_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;

-- 3. Table de règlement des espèces marchand (audit et support)
CREATE TABLE IF NOT EXISTS app_sugu.merchant_cash_settlements (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  delivery_id  UUID NOT NULL REFERENCES app_sugu.deliveries(id) ON DELETE CASCADE,
  order_id     UUID NOT NULL REFERENCES app_sugu.orders(id) ON DELETE CASCADE,
  merchant_id  UUID NOT NULL REFERENCES app_sugu.merchants(id) ON DELETE CASCADE,
  employee_id  UUID NOT NULL REFERENCES app_sugu.delivery_employees(id) ON DELETE CASCADE,
  amount       NUMERIC(12,2) NOT NULL CHECK (amount >= 0),
  status       TEXT NOT NULL DEFAULT 'pending_remittance'
                 CHECK (status IN ('pending_remittance', 'remitted', 'disputed')),
  collected_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  remitted_at  TIMESTAMPTZ,
  notes        TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_settlements_delivery
  ON app_sugu.merchant_cash_settlements(delivery_id);

CREATE INDEX IF NOT EXISTS idx_settlements_merchant_status
  ON app_sugu.merchant_cash_settlements(merchant_id, status);

CREATE INDEX IF NOT EXISTS idx_settlements_employee_status
  ON app_sugu.merchant_cash_settlements(employee_id, status);

-- 4. Sécurité & RLS
ALTER TABLE app_sugu.merchant_cash_settlements ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  CREATE POLICY "Service role full access on settlements"
    ON app_sugu.merchant_cash_settlements FOR ALL
    TO service_role USING (true) WITH CHECK (true);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY "Employee reads own settlements"
    ON app_sugu.merchant_cash_settlements FOR SELECT
    TO authenticated
    USING (employee_id IN (
      SELECT a.employee_id FROM app_sugu.accounts a WHERE a.id = auth.uid()
    ));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE POLICY "Merchant reads own settlements"
    ON app_sugu.merchant_cash_settlements FOR SELECT
    TO authenticated
    USING (merchant_id IN (
      SELECT a.merchant_id FROM app_sugu.accounts a WHERE a.id = auth.uid()
    ));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

GRANT ALL ON app_sugu.merchant_cash_settlements TO service_role;
GRANT SELECT ON app_sugu.merchant_cash_settlements TO authenticated;

NOTIFY pgrst, 'reload schema';
