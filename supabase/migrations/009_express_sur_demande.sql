-- ============================================================
-- SUGU EXPRESS — Migration 009 : l'admission devient explicite
--
-- Avant : `app_sugu.on_order_synced` créait une mission dès qu'une commande
-- Biolink payée en livraison était synchronisée. Le marchand n'avait aucun
-- choix, et une commande qu'il livre lui-même recevait quand même un livreur.
--
-- Après : une mission naît uniquement quand le marchand crée sa demande
-- (`app_biolink.deliveries`, insérée par `requestDelivery`). La fonction
-- `intake_order` est inchangée et reste idempotente.
--
-- Aucune mission existante n'est modifiée ni annulée.
--
-- Application : ce dépôt n'a pas d'historique de migrations enregistré
-- (`001`–`008` absents de `supabase_migrations.schema_migrations`). Ce fichier
-- s'applique donc manuellement (SQL editor / MCP), pas via `supabase db push`.
-- ============================================================

-- 1. Plus d'admission automatique à la synchronisation des commandes.
DROP TRIGGER IF EXISTS trg_on_order_synced ON app_sugu.orders;

-- 2. Admission sur la demande Biolink.
CREATE OR REPLACE FUNCTION app_sugu.on_biolink_delivery_requested()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = app_sugu, app_biolink
AS $$
DECLARE
  v_mirror UUID;
BEGIN
  -- Le pin boutique peut avoir été renseigné APRÈS la première commande
  -- payée : le miroir app_sugu.merchants ne se rafraîchit que sur une
  -- transition vers `paid`. Sans cette remise à jour, intake_order refuse la
  -- course (coordonnées marchand NULL) et le clic Express échoue pour de bon.
  UPDATE app_sugu.merchants m
  SET lat = p.location_lat,
      lng = p.location_lng
  FROM app_biolink.profiles p
  WHERE p.id = (SELECT o.store_id FROM app_biolink.orders o WHERE o.id = NEW.order_id)
    AND m.biolink_store_id = p.id
    AND p.location_lat IS NOT NULL
    AND p.location_lng IS NOT NULL
    AND (m.lat IS DISTINCT FROM p.location_lat OR m.lng IS DISTINCT FROM p.location_lng);

  -- NEW.order_id est un id app_biolink ; intake_order attend l'id miroir
  -- app_sugu. Sans cette traduction, le trigger ne ferait rien en silence.
  SELECT id INTO v_mirror
  FROM app_sugu.orders
  WHERE biolink_order_id = NEW.order_id;

  IF v_mirror IS NOT NULL THEN
    PERFORM app_sugu.intake_order(v_mirror);
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_on_biolink_delivery_requested ON app_biolink.deliveries;
CREATE TRIGGER trg_on_biolink_delivery_requested
  AFTER INSERT ON app_biolink.deliveries
  FOR EACH ROW
  WHEN (NEW.status::text = 'requested')
  EXECUTE FUNCTION app_sugu.on_biolink_delivery_requested();

NOTIFY pgrst, 'reload schema';
