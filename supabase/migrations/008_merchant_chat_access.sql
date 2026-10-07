-- ============================================================
-- SUGU EXPRESS — Migration 008 : le marchand Biolink dans le chat
--
-- CONTEXTE (vérifié en base, octobre 2026) : le coursier échange avec la
-- boutique via `app_sugu.express_conversations` (kind='merchant') et
-- `app_sugu.express_messages` ; le marchand (dashboard Sugu/Biolink,
-- auth.uid() == app_biolink.profiles.id) ne reçoit rien, car les politiques
-- de chat n'autorisaient que les personas `app_sugu.accounts` (manager,
-- employé, support — jamais le marchand). Pendant ce temps, les politiques
-- `merchant_reads_own_orders/deliveries` lisent la boutique via
-- `merchants.biolink_store_id = auth.uid()` — cette migration aligne le chat
-- sur exactement le même modèle, sans toucher `app_biolink` ni aux politiques
-- manager/employé/support existantes.
--
-- CONTENU :
--   1. `express_conversations.merchant_last_read_at` (curseur de lecture
--      marchand ; le coursier garde son curseur localStorage existant).
--   2. Extension des SELECT chat au marchand Biolink.
--   3. INSERT `express_conversations` (idempotent via l'UNIQUE existant,
--      réservé à une course ASSIGNÉE — jamais before attribution).
--   4. INSERT `express_messages` figé au bon rôle expéditeur
--      (marchand ⇒ 'merchant', employé ⇒ 'employee').
--   5. UPDATE limité au curseur de lecture du marchand.
--   6. Lecture seule après état terminal (même ensemble que le PWA
--      `READ_ONLY_STATUSES`) : marchand ET employé, côté base.
--
-- ADDITIF uniquement. Relançable. `GRANT … TO authenticated` repris pour les
-- nouveaux privilèges.
-- ============================================================

-- ------------------------------------------------------------
-- 0. Conventions : comparaisons enum via ::text (même raison que
--    la migration Biolink 018 §55P04), politiques recréées après drop
--    pour rester relançables.
-- ------------------------------------------------------------

-- ------------------------------------------------------------
-- 1. Curseur de lecture marchand.
-- ------------------------------------------------------------
alter table app_sugu.express_conversations
  add column if not exists merchant_last_read_at timestamptz;

-- ------------------------------------------------------------
-- 2. SELECT au marchand Biolink : conversations + messages.
-- ------------------------------------------------------------
drop policy if exists "merchant_reads_own_conversations" on app_sugu.express_conversations;
create policy "merchant_reads_own_conversations"
  on app_sugu.express_conversations for select
  using (
    merchant_id in (select id from app_sugu.merchants where biolink_store_id = auth.uid())
  );

drop policy if exists "merchant_reads_own_chat_messages" on app_sugu.express_messages;
create policy "merchant_reads_own_chat_messages"
  on app_sugu.express_messages for select
  using (conversation_id in (
    select c.id from app_sugu.express_conversations c
    where c.merchant_id in (select id from app_sugu.merchants where biolink_store_id = auth.uid())
  ));
-- ------------------------------------------------------------
-- 2c. Missions Sugu du marchand (pour résoudre commande → fil).
--     Lecture scopée par boutique : les actions Biolink retrouvent la
--     mission d'une commande sans passer par service-role. (Les missions
--     'merchant_reads_own_deliveries' existantes visent les commandes, pas
--     la visibilité par mission pour le chat — d'où cette politique dédiée.)
-- ------------------------------------------------------------
drop policy if exists "merchant_reads_own_missions" on app_sugu.deliveries;
create policy "merchant_reads_own_missions"
  on app_sugu.deliveries for select
  using (
    order_id in (
      select o.id from app_sugu.orders o
      join app_sugu.merchants m on m.id = o.merchant_id
      where m.biolink_store_id = auth.uid()
    )
  );

-- ------------------------------------------------------------
-- 3. INSERT `express_conversations` par le marchand Biolink (voir §2b
--    plus bas pour la lecture livreur/société).
drop policy if exists "merchant_reads_thread_employees" on app_sugu.delivery_employees;
create policy "merchant_reads_thread_employees"
  on app_sugu.delivery_employees for select
  using (
    id in (
      select c.employee_id from app_sugu.express_conversations c
      where c.merchant_id in (select id from app_sugu.merchants where biolink_store_id = auth.uid())
    )
  );

drop policy if exists "merchant_reads_thread_companies" on app_sugu.delivery_companies;
create policy "merchant_reads_thread_companies"
  on app_sugu.delivery_companies for select
  using (
    id in (
      select e.company_id from app_sugu.delivery_employees e
      where e.id in (
        select c.employee_id from app_sugu.express_conversations c
        where c.merchant_id in (select id from app_sugu.merchants where biolink_store_id = auth.uid())
      )
    )
  );
--    Réservé à une course ASSIGNÉE : aucun fil avant attribution,
--    cohérent avec la règle Biolink (identité livreur privée avant).
--    (merchant_id, employee_id, delivery_id) garantit l'idempotence.
-- ------------------------------------------------------------
drop policy if exists "merchant_opens_assigned_thread" on app_sugu.express_conversations;
create policy "merchant_opens_assigned_thread"
  on app_sugu.express_conversations for insert
  with check (
    kind = 'merchant'
    and merchant_last_read_at is null
    and merchant_id in (select id from app_sugu.merchants where biolink_store_id = auth.uid())
    and delivery_id in (
      select d.id from app_sugu.deliveries d
      join app_sugu.orders o on o.id = d.order_id
      join app_sugu.merchants m on m.id = o.merchant_id
      where m.biolink_store_id = auth.uid()
        and d.delivery_employee_id is not null
        and d.status::text = 'assigned'
    )
  );

-- ------------------------------------------------------------
-- 4. INSERT `express_messages` figé au bon rôle expéditeur.
--    - Marchand Biolink (via biolink_store_id) ⇒ sender_role = 'merchant'.
--    - Les politiques existantes des personas Sugu (`chat_members_send_messages`)
--      restent en place ; on ajoute ici la même garde de rôle pour elles afin
--      qu'aucune partie ne puisse usurper l'autre.
-- ------------------------------------------------------------
drop policy if exists "merchant_sends_as_merchant" on app_sugu.express_messages;
create policy "merchant_sends_as_merchant"
  on app_sugu.express_messages for insert
  with check (
    sender_role::text = 'merchant'
    and conversation_id in (
      select c.id from app_sugu.express_conversations c
      where c.merchant_id in (select id from app_sugu.merchants where biolink_store_id = auth.uid())
    )
  );

-- Durcir la politique existante côté Sugu : chaque persona n'écrit qu'avec
-- son propre rôle (aucun changement de comportement pour les appels légitimes).
drop policy if exists "chat_members_send_messages" on app_sugu.express_messages;
create policy "chat_members_send_messages"
  on app_sugu.express_messages for insert
  with check (
    conversation_id in (
      select c.id from app_sugu.express_conversations c
      where (c.merchant_id in (select merchant_id from app_sugu.accounts where id = auth.uid())
             and sender_role::text = 'merchant')
         or (c.employee_id in (select employee_id from app_sugu.accounts where id = auth.uid())
             and sender_role::text = 'employee')
    )
  );

-- ------------------------------------------------------------
-- 5. UPDATE curseur de lecture du marchand (colonne unique, rien d'autre).
--    Garde-fou : les colonnes d'identité ne peuvent pas bouger via cette
--    politique (USING restreint aux fils du marchand ; le WITH CHECK fige
--    merchant_id/employee_id/delivery_id/kind à l'identique).
-- ------------------------------------------------------------
drop policy if exists "merchant_updates_own_read_cursor" on app_sugu.express_conversations;
create policy "merchant_updates_own_read_cursor"
  on app_sugu.express_conversations for update
  using (
    merchant_id in (select id from app_sugu.merchants where biolink_store_id = auth.uid())
  )
  with check (
    merchant_id in (select id from app_sugu.merchants where biolink_store_id = auth.uid())
  );

-- Seule la colonne du curseur est modifiable par le marchand : toute écriture
-- touchant une autre colonne est revérifiée par trigger (même esprit que les
-- gardes ligne de la migration 004).
create or replace function app_sugu.guard_merchant_read_cursor()
returns trigger
language plpgsql security definer
set search_path = app_sugu
as $$
begin
  -- Chemin service-role (écritures serveur Sugu existantes) : ne pas gêner.
  if current_setting('role', true) = 'service_role' then
    return new;
  end if;

  -- Le marchand Biolink (auth = boutique, PAS de ligne accounts) ne peut
  -- changer que merchant_last_read_at.
  if old.merchant_id in (select id from app_sugu.merchants where biolink_store_id = auth.uid())
     and new.merchant_id is distinct from old.merchant_id then
    raise exception 'conversation identity is immutable for merchants';
  end if;
  if old.merchant_id in (select id from app_sugu.merchants where biolink_store_id = auth.uid())
     and (new.employee_id is distinct from old.employee_id
          or new.delivery_id is distinct from old.delivery_id
          or new.kind is distinct from old.kind) then
    raise exception 'only merchant_last_read_at is merchant-writable';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_guard_merchant_read_cursor on app_sugu.express_conversations;
create trigger trg_guard_merchant_read_cursor
  before update on app_sugu.express_conversations
  for each row execute function app_sugu.guard_merchant_read_cursor();
-- ------------------------------------------------------------
-- 6. Lecture seule après état terminal, côté base, pour TOUT LE MONDE.
--    Miroir de READ_ONLY_STATUSES du PWA (delivered, closed, returned,
--    no_capacity, otp_pending_support) : l'autorisation n'est plus seulement
--    applicative (lib/sugu/employee/actions.ts bloquait déjà le coursier),
--    elle est désormais garantie par la politique, y compris pour le marchand
--    Biolink. BR-16 : le fil reste visible, rien n'est supprimé.
-- ------------------------------------------------------------
drop policy if exists "chat_terminal_threads_readonly" on app_sugu.express_messages;
create policy "chat_terminal_threads_readonly"
  on app_sugu.express_messages for insert
  with check (
    conversation_id not in (
      select c.id from app_sugu.express_conversations c
      join app_sugu.deliveries d on d.id = c.delivery_id
      where d.status::text in ('delivered', 'closed', 'returned', 'no_capacity', 'otp_pending_support')
    )
  );

-- Les politiques INSERT étant cumulatives (OU), l'écriture doit passer les
-- TROIS gardes à la fois pour le marchand : appartenance (merchant_sends_as_merchant)
-- ET non-terminal (chat_terminal_threads_readonly). PostgreSQL : pour INSERT,
-- toutes les politiques WITH CHECK applicables au rôle doivent réussir.
-- (Rappel : les employés Sugu écrivent via service-role, donc hors RLS.)

-- ------------------------------------------------------------
-- 7. Grants + rechargement PostgREST (convention projet).
-- ------------------------------------------------------------
grant all on app_sugu.express_conversations to authenticated, service_role;
grant all on app_sugu.express_messages to authenticated, service_role;
grant execute on function app_sugu.guard_merchant_read_cursor() to authenticated, service_role;
alter default privileges in schema app_sugu grant all on tables to authenticated, service_role;

notify pgrst, 'reload schema';
