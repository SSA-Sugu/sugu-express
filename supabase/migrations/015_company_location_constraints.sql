-- ------------------------------------------------------------
-- 015 — Localisation de base des sociétés (optionnelle)
--
-- `delivery_companies.lat/lng` existent depuis 001 mais n'étaient ni
-- documentées ni contraintes. La localisation reste OPTIONNELLE : elle ne
-- conditionne jamais l'éligibilité au dispatch (W-03/FR-07). C'est un signal
-- faible, utilisé uniquement pour départager des sociétés dont les
-- statistiques sont proches.
--
-- À exécuter après vérification des données existantes. L'isolation RLS
-- correspondante est dans la migration 016 :
--   select count(*) from app_sugu.delivery_companies
--    where lat is not null or lng is not null;
--   select id, name from app_sugu.delivery_companies
--    where (lat is null) <> (lng is null);
-- ------------------------------------------------------------

-- Échoue tôt avec un message actionnable si des données héritées sont
-- incohérentes, au lieu de laisser PostgreSQL renvoyer une erreur de contrainte
-- sans indiquer quelles lignes corriger.
DO $$
DECLARE
  v_pairs bigint;
  v_ranges bigint;
BEGIN
  SELECT count(*) INTO v_pairs
  FROM app_sugu.delivery_companies
  WHERE (lat IS NULL) <> (lng IS NULL);

  IF v_pairs > 0 THEN
    RAISE EXCEPTION
      'Migration 015: % société(s) ont une latitude ou une longitude sans l''autre. Corrigez ces lignes avant de relancer.',
      v_pairs;
  END IF;

  SELECT count(*) INTO v_ranges
  FROM app_sugu.delivery_companies
  WHERE (lat IS NOT NULL AND (lat < -90 OR lat > 90))
     OR (lng IS NOT NULL AND (lng < -180 OR lng > 180));

  IF v_ranges > 0 THEN
    RAISE EXCEPTION
      'Migration 015: % société(s) ont des coordonnées hors limites. Corrigez ces lignes avant de relancer.',
      v_ranges;
  END IF;
END $$;

ALTER TABLE app_sugu.delivery_companies
  DROP CONSTRAINT IF EXISTS delivery_companies_lat_range,
  DROP CONSTRAINT IF EXISTS delivery_companies_lng_range,
  DROP CONSTRAINT IF EXISTS delivery_companies_latlng_pair;

ALTER TABLE app_sugu.delivery_companies
  ADD CONSTRAINT delivery_companies_lat_range
    CHECK (lat IS NULL OR lat BETWEEN -90 AND 90),
  ADD CONSTRAINT delivery_companies_lng_range
    CHECK (lng IS NULL OR lng BETWEEN -180 AND 180),
  ADD CONSTRAINT delivery_companies_latlng_pair
    CHECK ((lat IS NULL) = (lng IS NULL));

COMMENT ON COLUMN app_sugu.delivery_companies.lat IS
  'Latitude de la localisation de base (optionnelle). Signal faible de dispatch ; jamais une condition d''éligibilité.';

COMMENT ON COLUMN app_sugu.delivery_companies.lng IS
  'Longitude de la localisation de base (optionnelle). Signal faible de dispatch ; jamais une condition d''éligibilité.';

NOTIFY pgrst, 'reload schema';
