-- Geteilte Sammlungen: vorerst nur für den Besitzer lesbar. Der öffentliche
-- Abruf per Link kommt später über eine Funktion, die genau ein Token prüft –
-- eine pauschale Leseregel würde alle geteilten Sammlungen auflistbar machen.
drop policy if exists "read shared by token" on public.shared_collections;
create policy "select own share" on public.shared_collections
  for select using ((select auth.uid()) = owner);
