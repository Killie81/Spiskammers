-- Lister som limes inn (f.eks. julehandelen), og faste lister som kan brukes om igjen.

create table if not exists handleliste_mal (
  id          uuid primary key default gen_random_uuid(),
  husstand_id uuid not null references husstand(id) on delete cascade,
  navn        text not null,
  -- [{ "navn": "Seterrømme", "antall": 2, "notat": null, "avdeling": "meieri" }]
  varer       jsonb not null default '[]',
  opprettet   timestamptz not null default now()
);
create unique index if not exists handleliste_mal_navn on handleliste_mal(husstand_id, lower(navn));

alter table handleliste_mal enable row level security;
drop policy if exists mal_egen on handleliste_mal;
create policy mal_egen on handleliste_mal for all
  using (husstand_id = min_husstand()) with check (husstand_id = min_husstand());
grant select, insert, update, delete on handleliste_mal to authenticated;

-- Legg mange varer på listen i ett kall. Står en vare der fra før, økes antallet (som legg_til_handleliste).
-- Notatet legges i begrunnelsen. Returnerer hvor mange varer som ble lagt til.
create or replace function legg_til_mange(p_varer jsonb) returns integer
language plpgsql security invoker set search_path = public as $$
declare v jsonb; vid uuid; n integer := 0;
begin
  for v in select * from jsonb_array_elements(p_varer) loop
    if coalesce(trim(v->>'navn'), '') = '' then continue; end if;
    vid := legg_til_handleliste(trim(v->>'navn'), greatest(coalesce((v->>'antall')::int, 1), 1), nullif(v->>'avdeling', ''));
    if nullif(trim(v->>'notat'), '') is not null then
      update handleliste_vare set begrunnelse = concat_ws(' · ', nullif(begrunnelse, ''), trim(v->>'notat'))
      where id = vid and coalesce(begrunnelse, '') not ilike '%' || trim(v->>'notat') || '%';
    end if;
    n := n + 1;
  end loop;
  return n;
end $$;

grant execute on function legg_til_mange(jsonb) to authenticated;
