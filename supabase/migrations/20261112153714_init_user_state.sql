-- Medienradar: Cloud-Sync des lokalen App-Zustands + Profile
create table public.user_state (
  user_id uuid primary key references auth.users (id) on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.user_state enable row level security;

create policy "select own state" on public.user_state
  for select using ((select auth.uid()) = user_id);
create policy "insert own state" on public.user_state
  for insert with check ((select auth.uid()) = user_id);
create policy "update own state" on public.user_state
  for update using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "delete own state" on public.user_state
  for delete using ((select auth.uid()) = user_id);

-- Geteilte Sammlungen (Link-Freigabe, widerrufbar): Snapshot als JSON
create table public.shared_collections (
  token text primary key,
  owner uuid not null references auth.users (id) on delete cascade,
  title text not null,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.shared_collections enable row level security;

-- Jeder mit dem Link (Token) darf lesen; schreiben nur der Besitzer
create policy "read shared by token" on public.shared_collections
  for select using (true);
create policy "insert own share" on public.shared_collections
  for insert with check ((select auth.uid()) = owner);
create policy "update own share" on public.shared_collections
  for update using ((select auth.uid()) = owner)
  with check ((select auth.uid()) = owner);
create policy "delete own share" on public.shared_collections
  for delete using ((select auth.uid()) = owner);
