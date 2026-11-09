-- ============================================================
-- SUGU EXPRESS — Migration 012 : espace Support / Dev
--
-- Sugu Express est une application INTERNE : aucune inscription publique.
--   · le dev principal (rôle `support`, ou `org` historique) crée, approuve,
--     suspend et supprime/archive les sociétés partenaires ;
--   · le dev principal ajoute des admins (rôle `support_admin`) : ils traitent
--     les litiges et consultent l'historique, mais ne gèrent PAS les sociétés ;
--   · les coursiers sont créés par le gestionnaire de leur société (inchangé) ;
--   · l'espace Support est relié à UN SEUL numéro WhatsApp Business.
--
-- Contenu :
--   1. rôle `support_admin` (persona_role)
--   2. sociétés : contact gestionnaire, créateur, archivage
--   3. incidents : prise en charge + type de résolution
--   4. réglages : numéro WhatsApp Business du support
--   5. support_members : profil des comptes support (dev principal + admins)
--   6. support_audit_log : journal d'audit (qui / quoi / quand / pourquoi)
--   7. RLS + grants
--
-- Écrit uniquement dans `app_sugu`. À exécuter dans l'éditeur SQL Supabase
-- (comme 001 → 011), puis recharger l'application.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Rôle admin du Support
--    NB : une valeur d'enum ajoutée par ALTER TYPE ... ADD VALUE ne peut pas
--    être utilisée dans la même transaction (55P04). Toutes les contraintes /
--    politiques ci-dessous comparent donc `role::text` (cf. migration 005).
--    La contrainte accounts_single_target (005) autorise déjà ce rôle :
--    il n'est rattaché ni à un marchand, ni à une société, ni à un coursier.
-- ------------------------------------------------------------
DO $$ BEGIN
  ALTER TYPE app_sugu.persona_role ADD VALUE IF NOT EXISTS 'support_admin';
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ------------------------------------------------------------
-- 2. Sociétés créées par le Support (plus d'inscription par la société)
-- ------------------------------------------------------------
ALTER TABLE app_sugu.delivery_companies
  ADD COLUMN IF NOT EXISTS manager_name  TEXT,
  ADD COLUMN IF NOT EXISTS manager_phone TEXT,
  ADD COLUMN IF NOT EXISTS manager_email TEXT,
  ADD COLUMN IF NOT EXISTS created_by    UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS archived_at   TIMESTAMPTZ;

-- Une société archivée (supprimée avec historique) n'est plus proposée au
-- dispatch ; ses livraisons passées restent consultables (audit).
CREATE INDEX IF NOT EXISTS idx_companies_archived
  ON app_sugu.delivery_companies(archived_at);

-- ------------------------------------------------------------
-- 3. Litiges : prise en charge et type de résolution
-- ------------------------------------------------------------
ALTER TABLE app_sugu.delivery_incidents
  ADD COLUMN IF NOT EXISTS claimed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS claimed_at TIMESTAMPTZ;

ALTER TABLE app_sugu.delivery_incidents
  ADD COLUMN IF NOT EXISTS resolution_kind TEXT;

ALTER TABLE app_sugu.delivery_incidents
  DROP CONSTRAINT IF EXISTS delivery_incidents_resolution_kind_check;
ALTER TABLE app_sugu.delivery_incidents
  ADD CONSTRAINT delivery_incidents_resolution_kind_check CHECK (
    resolution_kind IS NULL OR resolution_kind IN (
      'resolved', 'no_action', 'founded',
      'payment_released', 'payment_blocked', 'return_confirmed'
    )
  );

CREATE INDEX IF NOT EXISTS idx_incidents_claimed
  ON app_sugu.delivery_incidents(claimed_by, status);

-- ------------------------------------------------------------
-- 4. Numéro WhatsApp Business du support (UN seul numéro, modifiable par le
--    dev principal uniquement). Format international sans « + » ni espaces.
-- ------------------------------------------------------------
ALTER TABLE app_sugu.platform_settings
  ADD COLUMN IF NOT EXISTS support_whatsapp_number TEXT;

-- ------------------------------------------------------------
-- 5. Profil des comptes support (dev principal + admins)
--    `accounts` ne porte pas de nom : on le garde ici. Le dev principal n'a
--    pas besoin de ligne (l'application retombe sur un libellé par défaut).
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_sugu.support_members (
  id             UUID PRIMARY KEY REFERENCES app_sugu.accounts(id) ON DELETE CASCADE,
  display_name   TEXT NOT NULL,
  email          TEXT,
  phone          TEXT,
  active         BOOLEAN NOT NULL DEFAULT TRUE,
  created_by     UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  deactivated_at TIMESTAMPTZ
);

-- ------------------------------------------------------------
-- 6. Journal d'audit du Support (PRD « Abuse/fraud controls » : toute action
--    privilégiée enregistre l'acteur, le motif et l'horodatage).
--    `target_type` : company | support_member | incident | settings.
--    Pour un litige, target_id = id de l'incident : le journal sert aussi de
--    chronologie du dossier (prise en charge, notes internes, décision).
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_sugu.support_audit_log (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id    UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_name  TEXT NOT NULL DEFAULT 'Support',
  actor_role  TEXT NOT NULL DEFAULT 'support',
  action      TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id   TEXT,
  summary     TEXT NOT NULL,
  details     JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_support_audit_created
  ON app_sugu.support_audit_log(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_support_audit_target
  ON app_sugu.support_audit_log(target_type, target_id, created_at);

-- ------------------------------------------------------------
-- 7. RLS + grants. Toutes les écritures passent par le client service-role
--    (actions serveur, après garde) ; la RLS n'ouvre que la LECTURE aux
--    comptes support (défense en profondeur, comme en 005).
-- ------------------------------------------------------------
ALTER TABLE app_sugu.support_members   ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_sugu.support_audit_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "support_reads_members" ON app_sugu.support_members;
CREATE POLICY "support_reads_members"
  ON app_sugu.support_members FOR SELECT
  USING (app_sugu.my_role()::text IN ('org','support','support_admin'));

DROP POLICY IF EXISTS "support_reads_audit_log" ON app_sugu.support_audit_log;
CREATE POLICY "support_reads_audit_log"
  ON app_sugu.support_audit_log FOR SELECT
  USING (app_sugu.my_role()::text IN ('org','support','support_admin'));

-- Les admins support voient et traitent les litiges (migration 005 : politiques
-- recréées pour inclure `support_admin`).
DROP POLICY IF EXISTS "support_reads_all_incidents" ON app_sugu.delivery_incidents;
CREATE POLICY "support_reads_all_incidents"
  ON app_sugu.delivery_incidents FOR SELECT
  USING (app_sugu.my_role()::text IN ('org','support','support_admin'));

DROP POLICY IF EXISTS "support_updates_all_incidents" ON app_sugu.delivery_incidents;
CREATE POLICY "support_updates_all_incidents"
  ON app_sugu.delivery_incidents FOR UPDATE
  USING (app_sugu.my_role()::text IN ('org','support','support_admin'));

DROP POLICY IF EXISTS "support_reads_all_offers" ON app_sugu.delivery_offers;
CREATE POLICY "support_reads_all_offers"
  ON app_sugu.delivery_offers FOR SELECT
  USING (app_sugu.my_role()::text IN ('org','support','support_admin'));

GRANT ALL    ON app_sugu.support_members   TO service_role;
GRANT SELECT ON app_sugu.support_members   TO authenticated;
GRANT ALL    ON app_sugu.support_audit_log TO service_role;
GRANT SELECT ON app_sugu.support_audit_log TO authenticated;

NOTIFY pgrst, 'reload schema';
