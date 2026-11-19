-- ------------------------------------------------------------
-- 017 — Localisation de société isolée + lecture de son compte
--
-- Deux défauts restaient ouverts après 016 :
--
-- 1. La politique marchand de 008 (`merchant_reads_thread_companies`) donne
--    au marchand l'accès à la LIGNE COMPLÈTE de `delivery_companies`, donc à
--    `lat/lng`. La RLS est ligne par ligne : impossible de cacher deux
--    colonnes tout en gardant la ligne lisible. On déplace donc la
--    localisation dans `company_locations`, qui n'a AUCUNE politique
--    marchand. Un marchand ne peut plus lire les coordonnées, même via
--    PostgREST avec son propre JWT.
--
-- 2. `accounts` a la RLS activée sans politique de lecture. Les politiques
--    historiques qui font `WHERE id = auth.uid()` sur `accounts` étaient donc
--    silencieusement vides. On ajoute la lecture de SA propre ligne, ce qui
--    répare ces politiques sans exposer l'annuaire des comptes.
--
-- La mise à jour société + localisation est atomique via
-- `update_company_profile`, appelée uniquement par le service-role.
-- ------------------------------------------------------------

-- ------------------------------------------------------------
-- 1. Table de localisation (une ligne max par société)
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_sugu.company_locations (
  company_id UUID PRIMARY KEY
    REFERENCES app_sugu.delivery_companies(id) ON DELETE CASCADE,
  lat        DOUBLE PRECISION NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng        DOUBLE PRECISION NOT NULL CHECK (lng BETWEEN -180 AND 180),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE app_sugu.company_locations IS
  'Localisation de base optionnelle d''une société. Signal faible de dispatch : jamais une condition d''éligibilité, jamais visible par un marchand.';

-- Reprise des données héritées. Le bloc dynamique rend la migration
-- rejouable : après la suppression des colonnes, il ne fait simplement rien.
DO $$
DECLARE
  v_bad BIGINT;
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'app_sugu'
      AND table_name = 'delivery_companies'
      AND column_name = 'lat'
  ) THEN
    -- Ne jamais supprimer une colonne en perdant une coordonnée orpheline.
    SELECT count(*) INTO v_bad
    FROM app_sugu.delivery_companies
    WHERE (lat IS NULL) <> (lng IS NULL);

    IF v_bad > 0 THEN
      RAISE EXCEPTION
        'Migration 017: % société(s) ont une latitude ou une longitude sans l''autre. Corrigez ces lignes avant de relancer.',
        v_bad;
    END IF;

    SELECT count(*) INTO v_bad
    FROM app_sugu.delivery_companies
    WHERE (lat IS NOT NULL AND (lat < -90 OR lat > 90))
       OR (lng IS NOT NULL AND (lng < -180 OR lng > 180));

    IF v_bad > 0 THEN
      RAISE EXCEPTION
        'Migration 017: % société(s) ont des coordonnées hors limites. Corrigez ces lignes avant de relancer.',
        v_bad;
    END IF;

    EXECUTE $mig$
      INSERT INTO app_sugu.company_locations (company_id, lat, lng, updated_at)
      SELECT id, lat, lng, NOW()
      FROM app_sugu.delivery_companies
      WHERE lat IS NOT NULL AND lng IS NOT NULL
      ON CONFLICT (company_id) DO UPDATE
        SET lat = EXCLUDED.lat,
            lng = EXCLUDED.lng,
            updated_at = NOW()
    $mig$;
  END IF;
END $$;

ALTER TABLE app_sugu.company_locations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "company_members_read_own_location" ON app_sugu.company_locations;
CREATE POLICY "company_members_read_own_location"
  ON app_sugu.company_locations FOR SELECT
  TO authenticated
  USING (company_id = app_sugu.my_company_id());

DROP POLICY IF EXISTS "support_reads_all_company_locations" ON app_sugu.company_locations;
CREATE POLICY "support_reads_all_company_locations"
  ON app_sugu.company_locations FOR SELECT
  TO authenticated
  USING (app_sugu.my_role()::text IN ('org', 'support', 'support_admin'));

REVOKE ALL ON app_sugu.company_locations FROM anon, authenticated;
GRANT SELECT ON app_sugu.company_locations TO authenticated;
GRANT ALL ON app_sugu.company_locations TO service_role;

-- Les colonnes historiques ne doivent plus être la source de vérité. Les
-- supprimer garantit qu'un `select *` marchand ne peut pas les récupérer.
ALTER TABLE app_sugu.delivery_companies
  DROP COLUMN IF EXISTS lat,
  DROP COLUMN IF EXISTS lng;

-- ------------------------------------------------------------
-- 2. RLS : chaque compte authentifié peut lire sa propre ligne
--    (et uniquement la sienne). Répare les politiques 001/005/008/011
--    qui font `SELECT ... FROM accounts WHERE id = auth.uid()`.
-- ------------------------------------------------------------
DROP POLICY IF EXISTS "accounts_read_self" ON app_sugu.accounts;
CREATE POLICY "accounts_read_self"
  ON app_sugu.accounts FOR SELECT
  TO authenticated
  USING (id = auth.uid());

GRANT SELECT ON app_sugu.accounts TO authenticated;

-- ------------------------------------------------------------
-- 3. Mise à jour atomique du profil société + localisation
--    Appelée par le service-role uniquement. `p_location_provided = false`
--    laisse la localisation inchangée ; `true` avec lat/lng NULL l'efface.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION app_sugu.update_company_profile(
  p_company_id UUID,
  p_name TEXT,
  p_manager_name TEXT,
  p_manager_phone TEXT,
  p_contact TEXT,
  p_location_provided BOOLEAN,
  p_lat DOUBLE PRECISION,
  p_lng DOUBLE PRECISION
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = app_sugu
AS $$
DECLARE
  v_updated INTEGER;
BEGIN
  IF p_name IS NULL OR btrim(p_name) = '' THEN
    RAISE EXCEPTION 'company name required';
  END IF;
  IF p_manager_name IS NULL OR btrim(p_manager_name) = '' THEN
    RAISE EXCEPTION 'manager name required';
  END IF;

  IF p_location_provided THEN
    IF p_lat IS NULL AND p_lng IS NULL THEN
      -- Effacement explicite.
      NULL;
    ELSIF p_lat IS NULL OR p_lng IS NULL THEN
      RAISE EXCEPTION 'both coordinates required';
    ELSIF p_lat < -90 OR p_lat > 90 THEN
      RAISE EXCEPTION 'latitude out of range';
    ELSIF p_lng < -180 OR p_lng > 180 THEN
      RAISE EXCEPTION 'longitude out of range';
    END IF;
  END IF;

  UPDATE app_sugu.delivery_companies
  SET name = p_name,
      manager_name = p_manager_name,
      manager_phone = p_manager_phone,
      contact = p_contact
  WHERE id = p_company_id
    AND archived_at IS NULL;

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated = 0 THEN
    RAISE EXCEPTION 'company not found or archived';
  END IF;

  IF p_location_provided THEN
    IF p_lat IS NULL AND p_lng IS NULL THEN
      DELETE FROM app_sugu.company_locations WHERE company_id = p_company_id;
    ELSE
      INSERT INTO app_sugu.company_locations (company_id, lat, lng, updated_at)
      VALUES (p_company_id, p_lat, p_lng, NOW())
      ON CONFLICT (company_id) DO UPDATE
        SET lat = EXCLUDED.lat,
            lng = EXCLUDED.lng,
            updated_at = NOW();
    END IF;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION app_sugu.update_company_profile(
  UUID, TEXT, TEXT, TEXT, TEXT, BOOLEAN, DOUBLE PRECISION, DOUBLE PRECISION
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION app_sugu.update_company_profile(
  UUID, TEXT, TEXT, TEXT, TEXT, BOOLEAN, DOUBLE PRECISION, DOUBLE PRECISION
) TO service_role;

NOTIFY pgrst, 'reload schema';
