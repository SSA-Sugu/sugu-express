-- ============================================================
-- SUGU EXPRESS — Migration 003 : flotte de coursiers (espace gestionnaire)
-- Étend `app_sugu.delivery_employees` des champs manquants pour la
-- supervision de flotte du tableau de bord gestionnaire :
--   · vehicle_type : type de véhicule (moto / vélo) — filtres Motos & Vélos.
--   · available    : disponibilité immédiate pour une attribution.
--   · active       : activé/désactivé par le gestionnaire (non attribuable si inactif).
--
-- Extension minimale et rétro-compatible : colonnes avec DEFAULT, donc les
-- employés existants (et les inserts de l'action `addEmployee` qui ne les
-- mentionne pas) reçoivent moto / disponible / actif. Aucune donnée perdue.
-- `contact` continue de servir de numéro de téléphone (déjà utilisé ainsi).
-- ============================================================

ALTER TABLE app_sugu.delivery_employees
  ADD COLUMN IF NOT EXISTS vehicle_type TEXT NOT NULL DEFAULT 'moto'
    CHECK (vehicle_type IN ('moto','velo'));

ALTER TABLE app_sugu.delivery_employees
  ADD COLUMN IF NOT EXISTS available BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE app_sugu.delivery_employees
  ADD COLUMN IF NOT EXISTS active BOOLEAN NOT NULL DEFAULT TRUE;

-- Index partiel : liste rapide des coursiers actifs d'une société (tableau de bord).
CREATE INDEX IF NOT EXISTS idx_employees_company_active
  ON app_sugu.delivery_employees(company_id)
  WHERE active;

-- ------------------------------------------------------------
-- Rechargement du cache de schéma PostgREST (convention projet) :
-- sans ce NOTIFY, l'API ne voit pas les nouvelles colonnes et renvoie
-- des erreurs de type « could not find the 'vehicle_type' column ».
-- ------------------------------------------------------------
NOTIFY pgrst, 'reload schema';
