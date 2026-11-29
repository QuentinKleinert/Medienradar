-- Betreiber der App: sehen in der Oberfläche zusätzlich die technische
-- Einrichtung (Schlüssel-Status). Für alle anderen bleibt sie verborgen.
create table public.app_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  added_at timestamptz not null default now()
);

-- Keine Richtlinien: Die Tabelle ist über die API weder lesbar noch
-- beschreibbar; Einträge setzt nur der Projektinhaber im Dashboard.
alter table public.app_admins enable row level security;

create or replace function public.is_app_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.app_admins a where a.user_id = (select auth.uid())
  )
$$;

revoke all on function public.is_app_admin() from public, anon;
grant execute on function public.is_app_admin() to authenticated;
