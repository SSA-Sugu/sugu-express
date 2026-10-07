-- ============================================================
-- SUGU EXPRESS — Migration 002 : notification "livraison terminée"
-- Ajoute une valeur à l'enum app_biolink.notification_type afin que
-- la fin d'une livraison Sugu puisse notifier le marchand dans SON
-- centre de notifications Biolink existant (règle 5 + 7).
--
-- Additif et non cassant : aucune valeur existante n'est modifiée.
-- NB : ALTER TYPE ... ADD VALUE ne doit pas être suivi d'autres
-- instructions dans la même transaction ; on l'isole donc ici.
-- ============================================================

DO $$
BEGIN
  ALTER TYPE app_biolink.notification_type ADD VALUE IF NOT EXISTS 'delivery_completed';
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- Rafraîchit le cache de schémas de l'API Supabase (PostgREST).
NOTIFY pgrst, 'reload schema';
