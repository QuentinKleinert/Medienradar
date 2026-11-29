-- Abruf einer geteilten Sammlung über genau ein Token.
-- Die Tabelle selbst bleibt für Fremde unlesbar (RLS: nur Besitzer); diese
-- Funktion gibt ausschließlich die Zeile zum übergebenen Token zurück, sodass
-- niemand alle geteilten Sammlungen auflisten kann.
create or replace function public.get_shared_collection(p_token text)
returns table (title text, data jsonb, updated_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select s.title, s.data, s.updated_at
  from public.shared_collections s
  where s.token = p_token
$$;

revoke all on function public.get_shared_collection(text) from public;
grant execute on function public.get_shared_collection(text) to anon, authenticated;

-- Nur lange, nicht erratbare Tokens zulassen und die Größe eines Schnappschusses begrenzen
alter table public.shared_collections
  add constraint shared_collections_token_length check (char_length(token) >= 32),
  add constraint shared_collections_data_size check (pg_column_size(data) < 512000);

-- Höchstens 50 geteilte Sammlungen je Konto (Missbrauchsschutz)
create or replace function public.enforce_share_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.shared_collections s where s.owner = new.owner) >= 50 then
    raise exception 'Limit erreicht: höchstens 50 geteilte Sammlungen je Konto';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_share_limit() from public, anon, authenticated;

create trigger shared_collections_limit
  before insert on public.shared_collections
  for each row execute function public.enforce_share_limit();
