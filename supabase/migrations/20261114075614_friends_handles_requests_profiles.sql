-- ══ Nutzernamen: damit Freunde einen finden können ══
create table public.user_handles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  handle text not null,
  display_name text not null default '',
  accent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint user_handles_format check (handle ~ '^[a-z0-9_]{3,20}$'),
  constraint user_handles_name_len check (char_length(display_name) <= 40)
);
create unique index user_handles_handle_key on public.user_handles (handle);

alter table public.user_handles enable row level security;
-- Direkt lesbar ist nur der eigene Eintrag; alles andere läuft über Funktionen.
create policy "select own handle" on public.user_handles
  for select using ((select auth.uid()) = user_id);

-- ══ Freundschaften: Anfrage → Annahme ══
create table public.friendships (
  id uuid primary key default gen_random_uuid(),
  requester uuid not null references auth.users (id) on delete cascade,
  addressee uuid not null references auth.users (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  constraint friendships_no_self check (requester <> addressee)
);
-- Je Paar höchstens eine Freundschaft, egal wer gefragt hat
create unique index friendships_pair_key
  on public.friendships (least(requester, addressee), greatest(requester, addressee));
create index friendships_addressee_idx on public.friendships (addressee);
create index friendships_requester_idx on public.friendships (requester);

alter table public.friendships enable row level security;
create policy "see own friendships" on public.friendships
  for select using ((select auth.uid()) in (requester, addressee));
-- Beide Seiten dürfen beenden, zurückziehen oder ablehnen
create policy "end own friendships" on public.friendships
  for delete using ((select auth.uid()) in (requester, addressee));
-- Anlegen und Annehmen nur über die Funktionen unten.

-- ══ Profil, das nur angenommene Freunde lesen können ══
create table public.friend_profiles (
  owner uuid primary key references auth.users (id) on delete cascade,
  data jsonb not null check (pg_column_size(data) < 2000000),
  updated_at timestamptz not null default now()
);

alter table public.friend_profiles enable row level security;
create policy "owner reads friend profile" on public.friend_profiles
  for select using ((select auth.uid()) = owner);
create policy "owner inserts friend profile" on public.friend_profiles
  for insert with check ((select auth.uid()) = owner);
create policy "owner updates friend profile" on public.friend_profiles
  for update using ((select auth.uid()) = owner) with check ((select auth.uid()) = owner);
create policy "owner deletes friend profile" on public.friend_profiles
  for delete using ((select auth.uid()) = owner);
create policy "friends read friend profile" on public.friend_profiles
  for select using (
    exists (
      select 1 from public.friendships f
      where f.status = 'accepted'
        and (
          (f.requester = (select auth.uid()) and f.addressee = friend_profiles.owner)
          or (f.addressee = (select auth.uid()) and f.requester = friend_profiles.owner)
        )
    )
  );

create trigger friend_profiles_set_updated_at
  before insert or update on public.friend_profiles
  for each row execute function public.set_updated_at();

-- ══ Funktionen ══

-- Nutzernamen festlegen oder ändern
create or replace function public.set_handle(p_handle text, p_display_name text default '', p_accent text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  h text := lower(btrim(coalesce(p_handle, '')));
begin
  if uid is null then
    raise exception 'Nicht angemeldet';
  end if;
  if h !~ '^[a-z0-9_]{3,20}$' then
    return 'ungueltig';
  end if;
  if exists (select 1 from public.user_handles u where u.handle = h and u.user_id <> uid) then
    return 'vergeben';
  end if;
  insert into public.user_handles (user_id, handle, display_name, accent)
    values (uid, h, left(btrim(coalesce(p_display_name, '')), 40), left(p_accent, 16))
  on conflict (user_id) do update
    set handle = excluded.handle,
        display_name = excluded.display_name,
        accent = excluded.accent,
        updated_at = now();
  return 'ok';
exception when unique_violation then
  return 'vergeben';
end;
$$;

-- Freundschaftsanfrage an einen Nutzernamen
create or replace function public.send_friend_request(p_handle text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  target uuid;
  existing public.friendships%rowtype;
begin
  if uid is null then
    raise exception 'Nicht angemeldet';
  end if;
  if not exists (select 1 from public.user_handles u where u.user_id = uid) then
    return 'eigener_name_fehlt';
  end if;
  select u.user_id into target from public.user_handles u
    where u.handle = lower(btrim(coalesce(p_handle, '')));
  if target is null then
    return 'nicht_gefunden';
  end if;
  if target = uid then
    return 'selbst';
  end if;

  select * into existing from public.friendships f
    where least(f.requester, f.addressee) = least(uid, target)
      and greatest(f.requester, f.addressee) = greatest(uid, target);
  if found then
    if existing.status = 'accepted' then
      return 'bereits_befreundet';
    end if;
    if existing.requester = uid then
      return 'bereits_gesendet';
    end if;
    -- Die andere Person hatte schon gefragt → direkt annehmen
    update public.friendships set status = 'accepted', responded_at = now() where id = existing.id;
    return 'angenommen';
  end if;

  if (select count(*) from public.friendships f where f.requester = uid and f.status = 'pending') >= 30 then
    return 'limit';
  end if;
  insert into public.friendships (requester, addressee) values (uid, target);
  return 'gesendet';
exception when unique_violation then
  return 'bereits_gesendet';
end;
$$;

-- Anfrage annehmen oder ablehnen (nur die angefragte Person)
create or replace function public.respond_friend_request(p_id uuid, p_accept boolean)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
begin
  if uid is null then
    raise exception 'Nicht angemeldet';
  end if;
  if p_accept then
    update public.friendships set status = 'accepted', responded_at = now()
      where id = p_id and addressee = uid and status = 'pending';
  else
    delete from public.friendships where id = p_id and addressee = uid and status = 'pending';
  end if;
  if not found then
    return 'nicht_gefunden';
  end if;
  return 'ok';
end;
$$;

-- Eigene Freundschaften samt Namen der jeweils anderen Person
create or replace function public.list_friendships()
returns table (
  id uuid,
  status text,
  direction text,
  user_id uuid,
  handle text,
  display_name text,
  accent text,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    f.id,
    f.status,
    case when f.requester = (select auth.uid()) then 'ausgehend' else 'eingehend' end,
    o.other,
    u.handle,
    u.display_name,
    u.accent,
    f.created_at
  from public.friendships f
  cross join lateral (
    select case when f.requester = (select auth.uid()) then f.addressee else f.requester end as other
  ) o
  left join public.user_handles u on u.user_id = o.other
  where (select auth.uid()) in (f.requester, f.addressee)
  order by f.created_at desc
$$;

revoke all on function public.set_handle(text, text, text) from public, anon;
revoke all on function public.send_friend_request(text) from public, anon;
revoke all on function public.respond_friend_request(uuid, boolean) from public, anon;
revoke all on function public.list_friendships() from public, anon;
grant execute on function public.set_handle(text, text, text) to authenticated;
grant execute on function public.send_friend_request(text) to authenticated;
grant execute on function public.respond_friend_request(uuid, boolean) to authenticated;
grant execute on function public.list_friendships() to authenticated;
