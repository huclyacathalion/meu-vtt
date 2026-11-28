-- =====================================================================
-- meu-vtt — esquema do banco (Supabase)
-- Cole este arquivo inteiro no SQL Editor do Supabase e clique em "Run".
-- Pode rodar de novo sem problema: ele apaga e recria as funções/policies.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------- Tabelas ----------
create table if not exists public.rooms (
  id            uuid primary key default gen_random_uuid(),
  code          text not null unique,
  name          text not null check (char_length(name) between 1 and 80),
  gm_id         uuid not null references auth.users(id) on delete cascade,
  map_url       text,
  grid_size     int  not null default 70 check (grid_size between 10 and 500),
  grid_offset_x real not null default 0,
  grid_offset_y real not null default 0,
  grid_visible  boolean not null default true,
  created_at    timestamptz not null default now()
);

create table if not exists public.members (
  room_id uuid not null references public.rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  name    text not null check (char_length(name) between 1 and 40),
  role    text not null check (role in ('gm', 'player')),
  color   text not null,
  primary key (room_id, user_id)
);

create table if not exists public.tokens (
  id         uuid primary key default gen_random_uuid(),
  room_id    uuid not null references public.rooms(id) on delete cascade,
  name       text not null default '' check (char_length(name) <= 60),
  x          real not null default 0,
  y          real not null default 0,
  size       real not null default 1 check (size between 0.25 and 10),
  color      text not null default '#888888',
  image_url  text,
  owner_id   uuid references auth.users(id) on delete set null,
  hidden     boolean not null default false,
  hp         int,
  hp_max     int,
  updated_at timestamptz not null default now()
);
create index if not exists tokens_room_idx on public.tokens(room_id);

create table if not exists public.messages (
  id         uuid primary key default gen_random_uuid(),
  room_id    uuid not null references public.rooms(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  author     text not null check (char_length(author) <= 40),
  kind       text not null check (kind in ('chat', 'roll', 'system')),
  text       text not null default '' check (char_length(text) <= 2000),
  roll       jsonb,
  whisper_gm boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists messages_room_idx on public.messages(room_id, created_at desc);

-- ---------- Funções auxiliares (usadas pelas policies) ----------
-- Ficam num schema "private", que não é exposto pela API.
create schema if not exists private;
grant usage on schema private to authenticated;

create or replace function private.is_member(r uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members where room_id = r and user_id = auth.uid())
$$;

create or replace function private.is_gm(r uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.rooms where id = r and gm_id = auth.uid())
$$;

revoke all on function private.is_member(uuid), private.is_gm(uuid) from public, anon;
grant execute on function private.is_member(uuid), private.is_gm(uuid) to authenticated;

-- ---------- RPCs: criar / entrar numa mesa ----------
create or replace function public.create_room(p_name text, p_player_name text) returns public.rooms
language plpgsql security definer set search_path = public as $$
declare
  v_room rooms;
  v_code text;
  alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  loop
    v_code := '';
    for i in 1..6 loop
      v_code := v_code || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from rooms where code = v_code);
  end loop;
  insert into rooms (code, name, gm_id) values (v_code, p_name, auth.uid()) returning * into v_room;
  insert into members (room_id, user_id, name, role, color)
    values (v_room.id, auth.uid(), p_player_name, 'gm', '#e0a526');
  return v_room;
end $$;

create or replace function public.join_room(p_code text, p_player_name text) returns public.rooms
language plpgsql security definer set search_path = public as $$
declare
  v_room rooms;
  v_count int;
  colors text[] := array['#e0a526','#4f9de8','#5fbf6a','#d65a5a','#b06ad6','#e07f3a','#3fbfb5','#d46aa6'];
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  select * into v_room from rooms where code = upper(p_code);
  if not found then raise exception 'Mesa não encontrada. Confira o código.'; end if;
  select count(*) into v_count from members where room_id = v_room.id;
  insert into members (room_id, user_id, name, role, color)
    values (v_room.id, auth.uid(), p_player_name,
            case when v_room.gm_id = auth.uid() then 'gm' else 'player' end,
            colors[1 + (v_count % array_length(colors, 1))])
    on conflict (room_id, user_id) do update set name = excluded.name;
  return v_room;
end $$;

create or replace function public.find_my_room(p_code text) returns setof public.rooms
language sql stable security definer set search_path = public as $$
  select r.* from rooms r
  join members m on m.room_id = r.id and m.user_id = auth.uid()
  where r.code = upper(p_code)
$$;

revoke all on function public.create_room(text, text), public.join_room(text, text), public.find_my_room(text) from public, anon;
grant execute on function public.create_room(text, text), public.join_room(text, text), public.find_my_room(text) to authenticated;

-- Jogador só pode mover (x, y) o próprio token; o resto só o mestre altera.
create or replace function private.tokens_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  if private.is_gm(old.room_id) then return new; end if;
  if (new.room_id, new.name, new.size, new.color, new.image_url, new.owner_id, new.hidden, new.hp_max)
     is distinct from
     (old.room_id, old.name, old.size, old.color, old.image_url, old.owner_id, old.hidden, old.hp_max) then
    raise exception 'Somente o mestre pode alterar isso';
  end if;
  return new;
end $$;
revoke all on function private.tokens_guard() from public, anon, authenticated;

drop trigger if exists tokens_guard on public.tokens;
create trigger tokens_guard before update on public.tokens
  for each row execute function private.tokens_guard();

-- ---------- Row Level Security ----------
alter table public.rooms    enable row level security;
alter table public.members  enable row level security;
alter table public.tokens   enable row level security;
alter table public.messages enable row level security;

drop policy if exists rooms_select on public.rooms;
drop policy if exists rooms_update on public.rooms;
create policy rooms_select on public.rooms for select to authenticated using (private.is_member(id));
create policy rooms_update on public.rooms for update to authenticated using (private.is_gm(id));
revoke update on public.rooms from authenticated;
grant update (name, map_url, grid_size, grid_offset_x, grid_offset_y, grid_visible) on public.rooms to authenticated;

drop policy if exists members_select on public.members;
drop policy if exists members_update on public.members;
create policy members_select on public.members for select to authenticated using (private.is_member(room_id));
create policy members_update on public.members for update to authenticated using (user_id = auth.uid());
revoke update on public.members from authenticated;
grant update (name, color) on public.members to authenticated;

drop policy if exists tokens_select on public.tokens;
drop policy if exists tokens_insert on public.tokens;
drop policy if exists tokens_update on public.tokens;
drop policy if exists tokens_delete on public.tokens;
create policy tokens_select on public.tokens for select to authenticated
  using (private.is_member(room_id) and (not hidden or private.is_gm(room_id)));
create policy tokens_insert on public.tokens for insert to authenticated with check (private.is_gm(room_id));
create policy tokens_update on public.tokens for update to authenticated
  using (private.is_gm(room_id) or owner_id = auth.uid());
create policy tokens_delete on public.tokens for delete to authenticated using (private.is_gm(room_id));

drop policy if exists messages_select on public.messages;
drop policy if exists messages_insert on public.messages;
create policy messages_select on public.messages for select to authenticated
  using (private.is_member(room_id) and (not whisper_gm or user_id = auth.uid() or private.is_gm(room_id)));
create policy messages_insert on public.messages for insert to authenticated
  with check (private.is_member(room_id) and user_id = auth.uid() and kind in ('chat', 'roll'));

-- ---------- Tempo real ----------
do $$
declare t text;
begin
  foreach t in array array['rooms', 'members', 'tokens', 'messages'] loop
    if not exists (select 1 from pg_publication_tables
                   where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- ---------- Armazenamento de imagens (mapas e tokens) ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('images', 'images', true, 10485760, array['image/webp', 'image/png', 'image/jpeg'])
on conflict (id) do nothing;

drop policy if exists images_insert on storage.objects;
create policy images_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'images' and private.is_member(((storage.foldername(name))[1])::uuid));
