-- ============================================================
-- SUGU EXPRESS — Migration 014 : pont chat coursier ↔ messagerie marchand
--
-- CONTEXTE (vérifié en base) : le coursier écrit dans
-- `app_sugu.express_conversations` / `app_sugu.express_messages`, mais la
-- messagerie du marchand (dashboard Biolink) lit UNIQUEMENT
-- `app_biolink.conversations` / `app_biolink.messages`. Les deux magasins
-- n'avaient aucun lien : le message du coursier n'arrivait jamais dans l'onglet
-- « Messages » du marchand.
--
-- CONTENU (100 % ADDITIF, aucune table ni donnée supprimée) :
--   1. `app_sugu.biolink_chat_bridge` — correspondance biunivoque entre un fil
--      Sugu et un fil Biolink (`kind='courier'`).
--   2. Résolution du contexte Biolink d'un fil Sugu : boutique, commande et
--      livraison Biolink (via `merchants.biolink_store_id` et
--      `orders.biolink_order_id`).
--   3. Création idempotente du fil marchand côté Biolink (réutilise un fil
--      `courier` existant pour la même livraison).
--   4. Trigger AVANT/APRÈS écriture : message Sugu → message Biolink
--      (`sender_type='courier'`), et message Biolink → message Sugu
--      (`sender_role='employee'`). Une variable de session empêche la boucle.
--   5. Rattrapage des fils et messages déjà existants (dont le message du
--      18/11) : il apparaît dans la messagerie du marchand sans nouvelle action.
--
-- Le fil Biolink est créé avec `auto_reply_off = true` : AIDA ne répond jamais
-- à un coursier. `chat_origin = 'biolink'` pour que le fil reste dans l'onglet
-- Messages habituel du marchand.
--
-- Relançable. Finit par `notify pgrst, 'reload schema';`.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Table de correspondance
-- ------------------------------------------------------------
create table if not exists app_sugu.biolink_chat_bridge (
  sugu_conversation_id    uuid primary key
    references app_sugu.express_conversations(id) on delete cascade,
  biolink_conversation_id uuid not null unique
    references app_biolink.conversations(id) on delete cascade,
  created_at              timestamptz not null default now()
);

-- Écriture service-role uniquement : aucune politique n'est créée.
alter table app_sugu.biolink_chat_bridge enable row level security;
revoke all on app_sugu.biolink_chat_bridge from anon, authenticated;
grant all on app_sugu.biolink_chat_bridge to service_role;

-- ------------------------------------------------------------
-- 2. Contexte Biolink d'un fil Sugu
--    merchant_id → biolink_store_id
--    deliveries.order_id → orders.biolink_order_id
--    puis la livraison Biolink de cette commande (la plus récente).
-- ------------------------------------------------------------
create or replace function app_sugu.biolink_context_for_sugu_conversation(
  p_conversation_id uuid
)
returns table (store_id uuid, order_id uuid, delivery_id uuid)
language plpgsql
stable
security definer
set search_path = app_sugu, app_biolink, pg_temp
as $$
declare
  v_merchant_id    uuid;
  v_sugu_delivery  uuid;
  v_biolink_order  uuid;
  v_biolink_deliv  uuid;
begin
  select c.merchant_id, c.delivery_id
    into v_merchant_id, v_sugu_delivery
  from app_sugu.express_conversations c
  where c.id = p_conversation_id;

  if v_merchant_id is null then
    return;
  end if;

  select o.biolink_order_id
    into v_biolink_order
  from app_sugu.deliveries d
  join app_sugu.orders o on o.id = d.order_id
  where d.id = v_sugu_delivery;

  -- Fil ouvert sans mission (getOrCreateConversation) : on rattache la
  -- dernière mission de ce coursier chez ce marchand.
  if v_biolink_order is null then
    select o.biolink_order_id
      into v_biolink_order
    from app_sugu.deliveries d
    join app_sugu.orders o on o.id = d.order_id
    where d.delivery_employee_id = (
        select employee_id from app_sugu.express_conversations
        where id = p_conversation_id
      )
      and o.merchant_id = v_merchant_id
    order by d.requested_at desc
    limit 1;
  end if;

  if v_biolink_order is not null then
    select bd.id
      into v_biolink_deliv
    from app_biolink.deliveries bd
    where bd.order_id = v_biolink_order
    order by bd.created_at desc
    limit 1;
  end if;

  return query
    select
      (select m.biolink_store_id
         from app_sugu.merchants m
        where m.id = v_merchant_id),
      v_biolink_order,
      v_biolink_deliv;
end;
$$;

-- ------------------------------------------------------------
-- 3. Fil Biolink d'un fil Sugu (création idempotente)
-- ------------------------------------------------------------
create or replace function app_sugu.ensure_biolink_chat(p_sugu_conversation_id uuid)
returns uuid
language plpgsql
security definer
set search_path = app_sugu, app_biolink, pg_temp
as $$
declare
  v_bridged  uuid;
  v_store    uuid;
  v_order    uuid;
  v_delivery uuid;
  v_conv     uuid;
begin
  select b.biolink_conversation_id
    into v_bridged
  from app_sugu.biolink_chat_bridge b
  where b.sugu_conversation_id = p_sugu_conversation_id;

  if v_bridged is not null then
    return v_bridged;
  end if;

  select c.store_id, c.order_id, c.delivery_id
    into v_store, v_order, v_delivery
  from app_sugu.biolink_context_for_sugu_conversation(p_sugu_conversation_id) c;

  -- Boutique Biolink inconnue : on ne fabrique pas un fil orphelin.
  if v_store is null then
    return null;
  end if;

  -- Réutilise le fil coursier existant pour la même mission.
  if v_delivery is not null then
    select c.id
      into v_conv
    from app_biolink.conversations c
    where c.store_id = v_store
      and c.kind::text = 'courier'
      and c.delivery_id = v_delivery
    order by c.created_at asc
    limit 1;
  elsif v_order is not null then
    select c.id
      into v_conv
    from app_biolink.conversations c
    where c.store_id = v_store
      and c.kind::text = 'courier'
      and c.order_id = v_order
      and c.delivery_id is null
    order by c.created_at asc
    limit 1;
  end if;

  if v_conv is null then
    insert into app_biolink.conversations
      (store_id, order_id, delivery_id, kind, chat_origin, auto_reply_off)
    values
      (v_store, v_order, v_delivery, 'courier', 'biolink', true)
    returning id into v_conv;
  end if;

  -- `do nothing` couvre les deux conflits possibles (fil Sugu déjà ponté ou
  -- fil Biolink déjà rattaché) : mieux vaut fusionner deux fils que faire
  -- échouer l'envoi du coursier.
  insert into app_sugu.biolink_chat_bridge
    (sugu_conversation_id, biolink_conversation_id)
  values
    (p_sugu_conversation_id, v_conv)
  on conflict do nothing;

  select b.biolink_conversation_id
    into v_bridged
  from app_sugu.biolink_chat_bridge b
  where b.sugu_conversation_id = p_sugu_conversation_id;

  return coalesce(v_bridged, v_conv);
end;
$$;

-- ------------------------------------------------------------
-- 4a. Sugu → Biolink
-- ------------------------------------------------------------
create or replace function app_sugu.bridge_sugu_message_to_biolink()
returns trigger
language plpgsql
security definer
set search_path = app_sugu, app_biolink, pg_temp
as $$
declare
  v_biolink_conv uuid;
  v_sender       app_biolink.message_sender;
begin
  -- Le message vient déjà du pont (réponse marchand) : ne pas le renvoyer.
  if current_setting('sugu.chat_bridge', true) = '1' then
    return new;
  end if;

  v_biolink_conv := app_sugu.ensure_biolink_chat(new.conversation_id);
  if v_biolink_conv is null then
    return new;
  end if;

  v_sender := case
    when new.sender_role::text = 'employee' then 'courier'::app_biolink.message_sender
    else 'merchant'::app_biolink.message_sender
  end;

  perform set_config('sugu.chat_bridge', '1', true);

  insert into app_biolink.messages
    (conversation_id, sender_type, content, created_at, metadata)
  values
    (v_biolink_conv, v_sender, new.content, new.created_at, '{}'::jsonb);

  perform set_config('sugu.chat_bridge', '0', true);
  return new;
exception when others then
  -- Le pont ne doit JAMAIS empêcher le coursier d'envoyer son message.
  perform set_config('sugu.chat_bridge', '0', true);
  raise warning 'sugu chat bridge (sugu -> biolink) : %', sqlerrm;
  return new;
end;
$$;

drop trigger if exists trg_bridge_sugu_message_to_biolink on app_sugu.express_messages;
create trigger trg_bridge_sugu_message_to_biolink
  after insert on app_sugu.express_messages
  for each row execute function app_sugu.bridge_sugu_message_to_biolink();

-- Le fil apparaît dans la messagerie du marchand dès son ouverture, même
-- avant le premier message.
create or replace function app_sugu.bridge_sugu_conversation_to_biolink()
returns trigger
language plpgsql
security definer
set search_path = app_sugu, app_biolink, pg_temp
as $$
begin
  if current_setting('sugu.chat_bridge', true) = '1' then
    return new;
  end if;
  perform app_sugu.ensure_biolink_chat(new.id);
  return new;
exception when others then
  raise warning 'sugu chat bridge (conversation) : %', sqlerrm;
  return new;
end;
$$;

drop trigger if exists trg_bridge_sugu_conversation_to_biolink on app_sugu.express_conversations;
create trigger trg_bridge_sugu_conversation_to_biolink
  after insert on app_sugu.express_conversations
  for each row execute function app_sugu.bridge_sugu_conversation_to_biolink();

-- ------------------------------------------------------------
-- 4b. Biolink → Sugu (réponse du marchand)
--     Le marchand répond depuis SON onglet Messages ; la réponse doit
--     remonter dans le fil du coursier.
-- ------------------------------------------------------------
create or replace function app_sugu.adopt_biolink_courier_conversation(
  p_biolink_conversation_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = app_sugu, app_biolink, pg_temp
as $$
declare
  v_existing        uuid;
  v_store           uuid;
  v_biolink_order   uuid;
  v_biolink_deliv   uuid;
  v_merchant_id     uuid;
  v_sugu_delivery   uuid;
  v_sugu_conv       uuid;
begin
  select b.sugu_conversation_id
    into v_existing
  from app_sugu.biolink_chat_bridge b
  where b.biolink_conversation_id = p_biolink_conversation_id;
  if v_existing is not null then
    return v_existing;
  end if;

  select c.store_id, c.order_id, c.delivery_id
    into v_store, v_biolink_order, v_biolink_deliv
  from app_biolink.conversations c
  where c.id = p_biolink_conversation_id
    and c.kind::text = 'courier';

  if v_store is null then
    return null;
  end if;

  select m.id
    into v_merchant_id
  from app_sugu.merchants m
  where m.biolink_store_id = v_store
  limit 1;
  if v_merchant_id is null then
    return null;
  end if;

  if v_biolink_deliv is not null then
    select d.id
      into v_sugu_delivery
    from app_biolink.deliveries bd
    join app_sugu.orders o on o.biolink_order_id = bd.order_id
    join app_sugu.deliveries d on d.order_id = o.id
    where bd.id = v_biolink_deliv
    order by d.requested_at desc
    limit 1;
  end if;

  -- Fil ouvert au niveau commande (pas encore de livraison Biolink) : on
  -- retrouve la mission Sugu par la commande, sinon le fil sans mission.
  if v_sugu_delivery is null and v_biolink_order is not null then
    select d.id
      into v_sugu_delivery
    from app_sugu.orders o
    join app_sugu.deliveries d on d.order_id = o.id
    where o.biolink_order_id = v_biolink_order
    order by d.requested_at desc
    limit 1;
  end if;

  if v_sugu_delivery is not null then
    select c.id
      into v_sugu_conv
    from app_sugu.express_conversations c
    where c.merchant_id = v_merchant_id
      and c.delivery_id = v_sugu_delivery
      and c.kind::text = 'merchant'
    order by c.created_at desc
    limit 1;
  else
    select c.id
      into v_sugu_conv
    from app_sugu.express_conversations c
    where c.merchant_id = v_merchant_id
      and c.delivery_id is null
      and c.kind::text = 'merchant'
    order by c.created_at desc
    limit 1;
  end if;

  if v_sugu_conv is null then
    return null;
  end if;

  insert into app_sugu.biolink_chat_bridge
    (sugu_conversation_id, biolink_conversation_id)
  values
    (v_sugu_conv, p_biolink_conversation_id)
  on conflict do nothing;

  return v_sugu_conv;
end;
$$;

create or replace function app_sugu.bridge_biolink_message_to_sugu()
returns trigger
language plpgsql
security definer
set search_path = app_sugu, app_biolink, pg_temp
as $$
declare
  v_kind     text;
  v_sugu_id  uuid;
  v_role     app_sugu.express_sender;
begin
  if current_setting('sugu.chat_bridge', true) = '1' then
    return new;
  end if;

  if new.sender_type::text not in ('merchant', 'courier') then
    return new;
  end if;

  if new.content is null or length(btrim(new.content)) = 0 then
    return new;
  end if;

  select c.kind::text
    into v_kind
  from app_biolink.conversations c
  where c.id = new.conversation_id;

  if v_kind is distinct from 'courier' then
    return new;
  end if;

  select b.sugu_conversation_id
    into v_sugu_id
  from app_sugu.biolink_chat_bridge b
  where b.biolink_conversation_id = new.conversation_id;

  if v_sugu_id is null then
    v_sugu_id := app_sugu.adopt_biolink_courier_conversation(new.conversation_id);
  end if;
  if v_sugu_id is null then
    return new;
  end if;

  v_role := case
    when new.sender_type::text = 'courier' then 'employee'::app_sugu.express_sender
    else 'merchant'::app_sugu.express_sender
  end;

  perform set_config('sugu.chat_bridge', '1', true);

  insert into app_sugu.express_messages
    (conversation_id, sender_role, content, created_at)
  values
    (v_sugu_id, v_role, new.content, new.created_at);

  perform set_config('sugu.chat_bridge', '0', true);
  return new;
exception when others then
  -- Le pont ne doit JAMAIS empêcher le marchand de répondre.
  perform set_config('sugu.chat_bridge', '0', true);
  raise warning 'sugu chat bridge (biolink -> sugu) : %', sqlerrm;
  return new;
end;
$$;

drop trigger if exists trg_bridge_biolink_message_to_sugu on app_biolink.messages;
create trigger trg_bridge_biolink_message_to_sugu
  after insert on app_biolink.messages
  for each row execute function app_sugu.bridge_biolink_message_to_sugu();

-- ------------------------------------------------------------
-- 5. Rattrapage de l'existant
--    set_config(..., false) = portée session : le script SQL s'exécute sur une
--    seule connexion, les triggers du pont ignorent donc ces inserts.
-- ------------------------------------------------------------
do $$
declare
  r record;
begin
  perform set_config('sugu.chat_bridge', '1', false);

  for r in
    select c.id
    from app_sugu.express_conversations c
    order by c.created_at asc
  loop
    perform app_sugu.ensure_biolink_chat(r.id);
  end loop;

  insert into app_biolink.messages
    (conversation_id, sender_type, content, created_at, metadata)
  select
    b.biolink_conversation_id,
    (case when m.sender_role::text = 'employee'
          then 'courier' else 'merchant' end)::app_biolink.message_sender,
    m.content,
    m.created_at,
    '{}'::jsonb
  from app_sugu.express_messages m
  join app_sugu.biolink_chat_bridge b
    on b.sugu_conversation_id = m.conversation_id
  where not exists (
    select 1
    from app_biolink.messages bm
    where bm.conversation_id = b.biolink_conversation_id
      and bm.created_at = m.created_at
      and bm.content is not distinct from m.content
  );

  perform set_config('sugu.chat_bridge', '0', false);
end;
$$;

-- ------------------------------------------------------------
-- 6. Privilèges + rechargement du cache PostgREST
--    PostgreSQL accorde EXECUTE à PUBLIC par défaut : ces fonctions
--    SECURITY DEFINER écrivent dans deux schémas et ne doivent être
--    appelables que par le service role (les triggers, eux, n'ont pas besoin
--    de privilège d'exécution pour se déclencher).
-- ------------------------------------------------------------
revoke all on function app_sugu.biolink_context_for_sugu_conversation(uuid) from public, anon, authenticated;
revoke all on function app_sugu.ensure_biolink_chat(uuid) from public, anon, authenticated;
revoke all on function app_sugu.adopt_biolink_courier_conversation(uuid) from public, anon, authenticated;
revoke all on function app_sugu.bridge_sugu_message_to_biolink() from public, anon, authenticated;
revoke all on function app_sugu.bridge_sugu_conversation_to_biolink() from public, anon, authenticated;
revoke all on function app_sugu.bridge_biolink_message_to_sugu() from public, anon, authenticated;

grant execute on function app_sugu.biolink_context_for_sugu_conversation(uuid) to service_role;
grant execute on function app_sugu.ensure_biolink_chat(uuid) to service_role;
grant execute on function app_sugu.adopt_biolink_courier_conversation(uuid) to service_role;
grant execute on function app_sugu.bridge_sugu_message_to_biolink() to service_role;
grant execute on function app_sugu.bridge_sugu_conversation_to_biolink() to service_role;
grant execute on function app_sugu.bridge_biolink_message_to_sugu() to service_role;

notify pgrst, 'reload schema';
