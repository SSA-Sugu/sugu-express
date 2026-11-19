-- ------------------------------------------------------------
-- 016 — Isolation des données société
--
-- Les politiques 001/005 ouvraient la lecture de TOUTES les sociétés,
-- employés et zones à tout compte plateforme authentifié. Une société
-- pouvait donc lire les coordonnées, contacts et équipes de ses
-- concurrentes via l'API REST Supabase.
--
-- Les lectures applicatives passent déjà par le client service-role
-- (qui ignore la RLS) ; ce changement ferme uniquement l'accès direct
-- PostgREST. Aucune surface UI ne dépend de l'ancienne politique large.
--
-- Les politiques marchand de la migration 008 (fil de discussion) sont
-- conservées : un marchand ne voit que la société/le coursier avec lequel
-- il a déjà une conversation.
-- ------------------------------------------------------------

-- Anciennes politiques larges.
DROP POLICY IF EXISTS "platform_users_read_companies" ON app_sugu.delivery_companies;
DROP POLICY IF EXISTS "platform_users_read_employees" ON app_sugu.delivery_employees;
DROP POLICY IF EXISTS "platform_users_read_service_zones" ON app_sugu.company_service_zones;

-- Ancienne politique « société propriétaire » des zones, remplacée par la
-- politique unifiée gestionnaire + coursier ci-dessous.
DROP POLICY IF EXISTS "company_reads_own_service_zones" ON app_sugu.company_service_zones;

-- Politiques cibles (DROP pour rendre la migration rejouable).
DROP POLICY IF EXISTS "company_members_read_own_company" ON app_sugu.delivery_companies;
DROP POLICY IF EXISTS "support_reads_all_companies" ON app_sugu.delivery_companies;
DROP POLICY IF EXISTS "company_members_read_own_employees" ON app_sugu.delivery_employees;
DROP POLICY IF EXISTS "support_reads_all_employees" ON app_sugu.delivery_employees;
DROP POLICY IF EXISTS "company_members_read_own_service_zones" ON app_sugu.company_service_zones;
DROP POLICY IF EXISTS "support_reads_all_service_zones" ON app_sugu.company_service_zones;

-- `accounts` a la RLS activée sans politique de lecture : une sous-requête
-- directe dans une politique serait donc bloquée. Ce helper SECURITY DEFINER
-- (même modèle que my_role()) résout la société du gestionnaire OU du coursier
-- sans exposer la table accounts. Retourne NULL pour tout autre persona.
CREATE OR REPLACE FUNCTION app_sugu.my_company_id()
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = app_sugu
AS $$
  SELECT COALESCE(
    (SELECT a.company_id FROM app_sugu.accounts a WHERE a.id = auth.uid()),
    (
      SELECT e.company_id
      FROM app_sugu.delivery_employees e
      JOIN app_sugu.accounts a ON a.employee_id = e.id
      WHERE a.id = auth.uid()
    )
  );
$$;

REVOKE EXECUTE ON FUNCTION app_sugu.my_company_id() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_sugu.my_company_id() TO authenticated, service_role;

-- Société : gestionnaire ou coursier de cette société uniquement.
CREATE POLICY "company_members_read_own_company"
  ON app_sugu.delivery_companies FOR SELECT
  USING (id = app_sugu.my_company_id());

CREATE POLICY "support_reads_all_companies"
  ON app_sugu.delivery_companies FOR SELECT
  USING (app_sugu.my_role()::text IN ('org', 'support', 'support_admin'));

-- Employés : gestionnaire et coursiers de la même société uniquement.
CREATE POLICY "company_members_read_own_employees"
  ON app_sugu.delivery_employees FOR SELECT
  USING (company_id = app_sugu.my_company_id());

CREATE POLICY "support_reads_all_employees"
  ON app_sugu.delivery_employees FOR SELECT
  USING (app_sugu.my_role()::text IN ('org', 'support', 'support_admin'));

-- Zones : gestionnaire et coursiers de la même société uniquement.
CREATE POLICY "company_members_read_own_service_zones"
  ON app_sugu.company_service_zones FOR SELECT
  USING (company_id = app_sugu.my_company_id());

CREATE POLICY "support_reads_all_service_zones"
  ON app_sugu.company_service_zones FOR SELECT
  USING (app_sugu.my_role()::text IN ('org', 'support', 'support_admin'));

-- Aucun annuaire public : l'application n'utilise pas le client anon.
REVOKE SELECT ON app_sugu.delivery_companies, app_sugu.delivery_employees FROM anon;

NOTIFY pgrst, 'reload schema';
