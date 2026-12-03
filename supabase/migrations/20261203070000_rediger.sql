-- Rediger en vare i lageret: antall, mengde igjen og holdbarhetsdato.
-- Endringene logges som 'korrigering', så de ikke teller som forbruk, svinn eller kjøp i statistikken.

create or replace function rediger_pakninger(
  p_ider uuid[],                 -- pakningene i linjen (samme vare, samme sted)
  p_antall integer default null, -- nytt antall pakninger/stk (null = uendret)
  p_andel numeric default null,  -- ny mengde igjen 0–1 på alle (null = uendret)
  p_sett_dato boolean default false,
  p_holdbarhet date default null -- ny dato når p_sett_dato er true (null fjerner datoen)
) returns void
language plpgsql security invoker set search_path = public as $$
declare h uuid := min_husstand(); ider uuid[]; n integer; mal pakning%rowtype; r record;
begin
  select array_agg(id order by holdbarhet nulls last, registrert) into ider
  from pakning where id = any(p_ider) and husstand_id = h and status = 'aktiv';
  n := coalesce(array_length(ider, 1), 0);
  if n = 0 then raise exception 'Fant ikke varen'; end if;

  if p_sett_dato then
    update pakning set holdbarhet = p_holdbarhet, dato_type = case when p_holdbarhet is null then null else 'best_for' end
    where id = any(ider);
  end if;

  if p_andel is not null then
    if p_andel <= 0 or p_andel > 1 then raise exception 'Mengden må være mellom 1 og 100 %%'; end if;
    for r in select id, andel from pakning where id = any(ider) and andel <> p_andel loop
      insert into hendelse(husstand_id, pakning_id, type, andel_for, andel_etter, metode)
      values (h, r.id, 'korrigering', r.andel, p_andel, 'manuelt');
      update pakning set andel = p_andel, apnet = case when p_andel < 1 then coalesce(apnet, current_date) else apnet end
      where id = r.id;
    end loop;
  end if;

  if p_antall is not null and p_antall <> n then
    if p_antall < 1 then raise exception 'Antall må være minst 1 – bruk «Fjern» for å fjerne varen'; end if;
    if p_antall > n then
      -- Flere: kopier den første pakningen.
      select * into mal from pakning where id = ider[1];
      for i in 1 .. p_antall - n loop
        insert into pakning(husstand_id, produkt_id, sted, andel, holdbarhet, dato_type, pris, kvittering_id, apnet, innhold_g)
        values (h, mal.produkt_id, mal.sted, mal.andel, mal.holdbarhet, mal.dato_type, mal.pris, mal.kvittering_id, mal.apnet, mal.innhold_g)
        returning id into r;
        insert into hendelse(husstand_id, pakning_id, type, andel_for, andel_etter, sted_etter, metode)
        values (h, r.id, 'korrigering', 0, mal.andel, mal.sted, 'manuelt');
      end loop;
    else
      -- Færre: fjern de som går ut sist.
      for i in p_antall + 1 .. n loop
        perform registrer_uttak(ider[n - i + p_antall + 1], 0, 'korrigering', 'manuelt', null);
      end loop;
    end if;
  end if;
end $$;

grant execute on function rediger_pakninger(uuid[], integer, numeric, boolean, date) to authenticated;
