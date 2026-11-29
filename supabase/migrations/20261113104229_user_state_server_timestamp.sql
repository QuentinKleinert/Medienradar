-- Der Zeitstempel eines gespeicherten Stands kommt immer von der Datenbank,
-- nicht von der Uhr des jeweiligen Geräts. So lässt sich zuverlässig
-- erkennen, welcher Stand der neuere ist, auch wenn Geräteuhren abweichen.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function public.set_updated_at() from public, anon, authenticated;

create trigger user_state_set_updated_at
  before insert or update on public.user_state
  for each row execute function public.set_updated_at();
