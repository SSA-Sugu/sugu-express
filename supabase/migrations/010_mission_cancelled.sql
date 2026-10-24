-- ============================================================
-- SUGU EXPRESS — Migration 010 : statut « cancelled »
--
-- Quand une commande Biolink est annulée avant la récupération du colis, la
-- mission Express doit mourir avec elle (audit rôles M12) : sans statut
-- dédié, le dispatch continuait de proposer la course et un coursier se
-- déplaçait pour un colis déjà remis en rayon.
--
-- La transition est posée côté Biolink (migration 040, fonction
-- `cancel_delivery_for_order`, appelée par le trigger d'annulation de
-- commande). Cette migration ajoute seulement la valeur d'énumération.
--
-- Application : ce dépôt n'a pas d'historique de migrations enregistré
-- (`001`–`009` absents de `supabase_migrations.schema_migrations`). Ce fichier
-- s'applique donc manuellement (SQL editor / MCP), pas via `supabase db push`,
-- et AVANT la migration 040 de Sugu.
-- ============================================================

DO $$ BEGIN
  ALTER TYPE app_sugu.delivery_status ADD VALUE IF NOT EXISTS 'cancelled';
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

NOTIFY pgrst, 'reload schema';
