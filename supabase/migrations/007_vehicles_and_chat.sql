-- ============================================================
-- SUGU EXPRESS — Migration 007 : types de véhicule + chat marchand uniquement
--
-- Deux décisions produit confirmées :
--   7.1 VÉHICULES — le vélo n'est pas un véhicule supporté. Le parc se limite
--       à la moto (`moto`) et, en option, à la voiture (`car`). Les lignes
--       existantes en `velo` sont basculées en `moto` (aucune perte : le
--       véhicule n'intervient dans aucun calcul — ni tarif, ni dispatch, ni
--       capacité, cf. FR-05/06 et D-03).
--   7.2 CHAT — le coursier n'échange dans l'application QU'AVEC LE MARCHAND
--       (boutique de retrait), qui est son client direct de Sugu Express. Le
--       destinataire (« client » de la commande) n'a pas de fil intégré : il
--       se contacte uniquement par téléphone (appel sortant). Les fils
--       `kind='client'` sont donc fusionnés dans le fil marchand de la même
--       mission, sans perte de message, et la contrainte de colonne est
--       resserrée à `merchant`.
--
-- ADDITIF : aucune colonne ni table supprimée, aucune donnée perdue.
-- Écrit uniquement dans `app_sugu`. Finit par `NOTIFY pgrst, 'reload schema';`.
-- ============================================================

-- ------------------------------------------------------------
-- 7.1 Véhicules : moto (défaut) / voiture, plus de vélo
-- ------------------------------------------------------------

-- Basculer les vélos existants vers la moto AVANT de resserrer la contrainte
-- (sinon la nouvelle contrainte refuserait les lignes existantes).
UPDATE app_sugu.delivery_employees
SET vehicle_type = 'moto'
WHERE vehicle_type = 'velo';

-- Remplacement de la contrainte, quel que soit son nom généré : on cible
-- toute contrainte CHECK de la table dont la définition mentionne 'velo'.
-- (Idempotent : relancer la migration ne casse rien.)
DO $$
DECLARE
  v_rec RECORD;
BEGIN
  FOR v_rec IN
    SELECT c.conname
    FROM pg_catalog.pg_constraint c
    JOIN pg_catalog.pg_class     t ON t.oid = c.conrelid
    JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'app_sugu'
      AND t.relname = 'delivery_employees'
      AND c.contype = 'c'
      AND pg_catalog.pg_get_constraintdef(c.oid) LIKE '%velo%'
  LOOP
    EXECUTE format('ALTER TABLE app_sugu.delivery_employees DROP CONSTRAINT %I', v_rec.conname);
    RAISE NOTICE 'delivery_employees : contrainte % retirée (vélo non supporté)', v_rec.conname;
  END LOOP;
END $$;

ALTER TABLE app_sugu.delivery_employees
  DROP CONSTRAINT IF EXISTS delivery_employees_vehicle_type_check;

-- `car` = voiture, optionnelle : le modèle la représente, l'interface ne
-- propose aujourd'hui que la moto (le parc réel est moto).
ALTER TABLE app_sugu.delivery_employees
  ADD CONSTRAINT delivery_employees_vehicle_type_check
  CHECK (vehicle_type IN ('moto','car'));

-- ------------------------------------------------------------
-- 7.2 Chat : le coursier n'échange qu'avec le marchand
--
--     Fusion sans perte : les messages d'un fil « client » sont d'abord
--     rattachés au fil marchand de la MÊME mission ; les fils « client »
--     vidés sont supprimés ; et si aucun fil marchand n'existe pour une
--     mission, le fil « client » restant est simplement reclassé en
--     `merchant` (il devient le fil de la mission) — ses messages restent
--     donc en place. Il ne reste alors aucun fil `kind='client'`.
--
--     Ordre : repointage, suppression des fils vidés, reclassement des
--     orphelins, puis resserrage.
-- ------------------------------------------------------------

-- 1. Rattachage des messages des fils « client » au fil marchand survivant
--    (même trio marchand/coursier/mission). Idempotent : relancer après une
--    exécution partielle ne change rien (les messages pointent déjà vers le
--    fil marchand, les fils « client » vides n'ont plus de messages).
UPDATE app_sugu.express_messages m
SET conversation_id = keep.id
FROM app_sugu.express_conversations c
JOIN app_sugu.express_conversations keep
  ON keep.kind = 'merchant'
 AND keep.merchant_id = c.merchant_id
 AND keep.employee_id = c.employee_id
 AND keep.delivery_id IS NOT DISTINCT FROM c.delivery_id
WHERE c.kind = 'client'
  AND m.conversation_id = c.id;

-- 2. Suppression des fils « client » désormais vides : un autre fil « client »
--    pour la même mission aurait trouvé le même fil marchand survivant à
--    l'étape 1, donc chacun a transféré ses messages avant d'être supprimé.
--    (Ne RIEN insérer/maj ici : un reclassement en 'merchant' violerait la
--    contrainte d'unicité (merchant_id, employee_id, delivery_id, kind) pour
--    les missions qui ont déjà leur fil marchand.)
DELETE FROM app_sugu.express_conversations
WHERE kind = 'client'
  AND NOT EXISTS (
    SELECT 1
    FROM app_sugu.express_messages m
    WHERE m.conversation_id = app_sugu.express_conversations.id
  );

-- 3. Les fils « client » encore NON vides n'ont aucun fil marchand équivalent :
--    ils sont le seul fil de leur mission — on les reclassifie en `merchant`
--    (leurs messages restent en place). Aucun conflit d'unicité possible : la
--    clause NOT EXISTS ci-dessous garantit l'absence de vis-à-vis marchand
--    pour le même trio.
UPDATE app_sugu.express_conversations c
SET kind = 'merchant'
WHERE c.kind = 'client'
  AND NOT EXISTS (
    SELECT 1
    FROM app_sugu.express_conversations m
    WHERE m.kind = 'merchant'
      AND m.merchant_id = c.merchant_id
      AND m.employee_id = c.employee_id
      AND m.delivery_id IS NOT DISTINCT FROM c.delivery_id
  );

-- 3. Resserrer la contrainte : un fil est toujours un fil marchand.
DO $$
DECLARE
  v_rec RECORD;
BEGIN
  FOR v_rec IN
    SELECT c.conname
    FROM pg_catalog.pg_constraint c
    JOIN pg_catalog.pg_class     t ON t.oid = c.conrelid
    JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'app_sugu'
      AND t.relname = 'express_conversations'
      AND c.contype = 'c'
      AND pg_catalog.pg_get_constraintdef(c.oid) LIKE '%client%'
  LOOP
    EXECUTE format('ALTER TABLE app_sugu.express_conversations DROP CONSTRAINT %I', v_rec.conname);
  END LOOP;
END $$;

ALTER TABLE app_sugu.express_conversations
  DROP CONSTRAINT IF EXISTS express_conversations_kind_merchant_only;

ALTER TABLE app_sugu.express_conversations
  ADD CONSTRAINT express_conversations_kind_merchant_only
  CHECK (kind = 'merchant');

-- NB : la valeur `client` de l'enum `app_sugu.express_sender` est conservée
-- (PostgreSQL ne retire pas une valeur d'enum sans recréer le type). Elle
-- n'est plus jamais produite : aucun fil « client » ne peut exister, donc
-- aucun message ne peut être envoyé avec ce rôle. Le type TypeScript
-- `ExpressSender` reste le miroir exact de la base.

-- ------------------------------------------------------------
-- 7.3 Rechargement du cache de schéma PostgREST (convention projet)
-- ------------------------------------------------------------
NOTIFY pgrst, 'reload schema';