-- ============================================================
-- SUGU EXPRESS — Migration 004 : PWA livreur (« Espace livreur »)
-- Extensions ADDITIVES pour le parcours de mission du coursier :
--   · Horodatages de points d'étape (checkpoints) sur `deliveries` :
--       confirmed_at (existant, « Mission assignée »)
--       → route_to_pickup_at (« En route vers le restaurant »)
--       → picked_up_at      (« Commande récupérée »)
--       → route_to_client_at (« En route vers le client »)
--       → delivered_at      (existant, posé par le trigger « delivered »).
--     L'étape courante est DÉRIVÉE de ces horodatages : pas de nouvel
--     enum, chaque étape laisse une trace auditable.
--   · `delivery_incidents` : signalement de problème par le coursier
--     (état d'incident visible, jamais silencieux).
--   · Chat : `express_conversations.kind` distingue le fil « Marchand »
--     du fil « Client » (destinataire) d'une même mission ; l'enum
--     `express_sender` gagne 'client' (écrits côté Biolink à terme).
--
-- Rétro-compatibilité : colonnes NULLABLE avec DEFAULT implicite, aucune
-- donnée existante modifiée, aucun impact sur le tableau de bord
-- gestionnaire ni sur `app_biolink` (aucune écriture hors app_sugu).
-- ============================================================

-- ------------------------------------------------------------
-- 1. Points d'étape du coursier sur `deliveries`
-- ------------------------------------------------------------
ALTER TABLE app_sugu.deliveries
  ADD COLUMN IF NOT EXISTS route_to_pickup_at TIMESTAMPTZ;

ALTER TABLE app_sugu.deliveries
  ADD COLUMN IF NOT EXISTS picked_up_at TIMESTAMPTZ;

ALTER TABLE app_sugu.deliveries
  ADD COLUMN IF NOT EXISTS route_to_client_at TIMESTAMPTZ;

-- Garde-fou d'ordre au niveau ligne (défense en profondeur ; la règle
-- métier complète, y compris « delivered » après « to_client », est
-- appliquée par la Server Action advanceMission) : impossible de poser
-- un horodatage si le précédent n'existe pas. Valide pour les lignes
-- existantes (les 3 colonnes y sont NULL).
ALTER TABLE app_sugu.deliveries
  DROP CONSTRAINT IF EXISTS deliveries_checkpoint_order;

ALTER TABLE app_sugu.deliveries
  ADD CONSTRAINT deliveries_checkpoint_order CHECK (
    (picked_up_at IS NULL OR route_to_pickup_at IS NOT NULL)
    AND (route_to_client_at IS NULL OR picked_up_at IS NOT NULL)
  );

-- ------------------------------------------------------------
-- 2. Incidents de livraison (signalement coursier)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_sugu.delivery_incidents (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  delivery_id UUID NOT NULL REFERENCES app_sugu.deliveries(id) ON DELETE CASCADE,
  employee_id UUID NOT NULL REFERENCES app_sugu.delivery_employees(id) ON DELETE CASCADE,
  note        TEXT NOT NULL CHECK (length(note) > 0),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_incidents_delivery
  ON app_sugu.delivery_incidents(delivery_id, created_at);

ALTER TABLE app_sugu.delivery_incidents ENABLE ROW LEVEL SECURITY;

-- Le coursier signale et relit les incidents de SES missions uniquement.
DROP POLICY IF EXISTS "employee_reports_own_delivery_incidents" ON app_sugu.delivery_incidents;
CREATE POLICY "employee_reports_own_delivery_incidents"
  ON app_sugu.delivery_incidents FOR INSERT
  WITH CHECK (
    employee_id IN (SELECT employee_id FROM app_sugu.accounts WHERE id = auth.uid())
    AND delivery_id IN (
      SELECT d.id FROM app_sugu.deliveries d
      WHERE d.delivery_employee_id IN (
        SELECT employee_id FROM app_sugu.accounts WHERE id = auth.uid()
      )
    )
  );

DROP POLICY IF EXISTS "employee_reads_own_delivery_incidents" ON app_sugu.delivery_incidents;
CREATE POLICY "employee_reads_own_delivery_incidents"
  ON app_sugu.delivery_incidents FOR SELECT
  USING (
    employee_id IN (SELECT employee_id FROM app_sugu.accounts WHERE id = auth.uid())
  );

-- La société gestionnaire lit les incidents de SES livraisons (supervision).
DROP POLICY IF EXISTS "company_reads_own_delivery_incidents" ON app_sugu.delivery_incidents;
CREATE POLICY "company_reads_own_delivery_incidents"
  ON app_sugu.delivery_incidents FOR SELECT
  USING (
    delivery_id IN (
      SELECT d.id FROM app_sugu.deliveries d
      WHERE d.delivery_company_id IN (
        SELECT company_id FROM app_sugu.accounts WHERE id = auth.uid()
      )
    )
  );

GRANT ALL ON app_sugu.delivery_incidents TO authenticated, service_role;

-- ------------------------------------------------------------
-- 3. Chat : fil « Marchand » vs fil « Client » par mission
--    `merchant_id` reste renseigné (contexte boutique de la commande),
--    `kind` + `delivery_id` identifient le fil.
-- ------------------------------------------------------------
ALTER TABLE app_sugu.express_conversations
  ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'merchant'
    CHECK (kind IN ('merchant','client'));

-- L'unicité historique (merchant, employee, delivery) doit inclure `kind`
-- pour autoriser DEUX fils (marchand + client) sur une même livraison.
ALTER TABLE app_sugu.express_conversations
  DROP CONSTRAINT IF EXISTS express_conversations_merchant_id_employee_id_delivery_id_key;

ALTER TABLE app_sugu.express_conversations
  DROP CONSTRAINT IF EXISTS express_conversations_merchant_employee_delivery_kind_key;

ALTER TABLE app_sugu.express_conversations
  ADD CONSTRAINT express_conversations_merchant_employee_delivery_kind_key
  UNIQUE (merchant_id, employee_id, delivery_id, kind);

-- Le destinataire (« client ») pourra écrire via l'app Biolink à terme.
DO $$ BEGIN
  ALTER TYPE app_sugu.express_sender ADD VALUE 'client';
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ------------------------------------------------------------
-- 4. Rechargement du cache de schéma PostgREST (convention projet) :
--    sans ce NOTIFY, l'API ne voit pas les nouvelles colonnes/tables.
-- ------------------------------------------------------------
NOTIFY pgrst, 'reload schema';
