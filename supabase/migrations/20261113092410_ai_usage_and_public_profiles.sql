-- ── KI-Nutzung je Konto und Tag (Schutz des kostenlosen Groq-Kontingents) ──
create table public.ai_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null default current_date,
  count integer not null default 0,
  primary key (user_id, day)
);

alter table public.ai_usage enable row level security;

-- Jeder darf nur den eigenen Zähler lesen; geschrieben wird ausschließlich
-- über die Funktion unten.
create policy "select own ai usage" on public.ai_usage
  for select using ((select auth.uid()) = user_id);

-- Erhöht den Tageszähler des angemeldeten Nutzers und gibt den neuen Stand
-- zurück. Die Edge Function vergleicht ihn mit dem Limit.
create or replace function public.bump_ai_usage()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  c integer;
begin
  if (select auth.uid()) is null then
    raise exception 'Nicht angemeldet';
  end if;
  insert into public.ai_usage (user_id, day, count)
    values ((select auth.uid()), current_date, 1)
  on conflict (user_id, day)
    do update set count = public.ai_usage.count + 1
  returning count into c;
  return c;
end;
$$;

revoke all on function public.bump_ai_usage() from public, anon;
grant execute on function public.bump_ai_usage() to authenticated;

-- ── Teilbares Profil: ein Schnappschuss je Konto, Abruf nur per Token ──
create table public.public_profiles (
  token text primary key check (char_length(token) >= 32),
  owner uuid not null unique references auth.users (id) on delete cascade,
  data jsonb not null check (pg_column_size(data) < 2000000),
  updated_at timestamptz not null default now()
);

alter table public.public_profiles enable row level security;

create policy "select own profile share" on public.public_profiles
  for select using ((select auth.uid()) = owner);
create policy "insert own profile share" on public.public_profiles
  for insert with check ((select auth.uid()) = owner);
create policy "update own profile share" on public.public_profiles
  for update using ((select auth.uid()) = owner)
  with check ((select auth.uid()) = owner);
create policy "delete own profile share" on public.public_profiles
  for delete using ((select auth.uid()) = owner);

create or replace function public.get_public_profile(p_token text)
returns table (data jsonb, updated_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select p.data, p.updated_at
  from public.public_profiles p
  where p.token = p_token
$$;

revoke all on function public.get_public_profile(text) from public;
grant execute on function public.get_public_profile(text) to anon, authenticated;
