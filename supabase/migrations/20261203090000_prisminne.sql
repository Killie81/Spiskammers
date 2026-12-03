-- Prisminne: hva dere betalte sist for hver vare, og kilopris der den finnes.
-- Brukes som estimat på handlelisten når Kassalapp ikke har prisen.

alter table pakning add column if not exists kilopris numeric;

-- Kilopris fra kvitteringen (løsvekt, eller pris og vekt på linjen).
create or replace function sett_kilopris(p_ider uuid[], p_kilopris numeric) returns void
language plpgsql security invoker set search_path = public as $$
begin
  if p_kilopris is null or p_kilopris <= 0 then return; end if;
  update pakning set kilopris = round(p_kilopris, 2)
  where id = any(p_ider) and husstand_id = min_husstand();
end $$;
grant execute on function sett_kilopris(uuid[], numeric) to authenticated;

-- Siste kjøp per vare. Kiloprisen tas fra kvitteringen, eller regnes ut fra pakningsstørrelsen.
create or replace view prisminne with (security_invoker = true) as
  select distinct on (p.produkt_id)
    p.produkt_id, pr.navn, pr.kategori,
    round(p.pris, 2) as siste_pris,
    round(coalesce(
      p.kilopris,
      case when pr.pakning_enhet = 'g'  and pr.pakning_mengde > 0 then p.pris / (pr.pakning_mengde / 1000.0)
           when pr.pakning_enhet = 'kg' and pr.pakning_mengde > 0 then p.pris / pr.pakning_mengde end
    ), 2) as kilopris,
    k.butikk,
    coalesce(k.dato, p.registrert::date) as dato,
    (select round(avg(x.pris), 2) from (
       select p2.pris from pakning p2 left join kvittering k2 on k2.id = p2.kvittering_id
       where p2.produkt_id = p.produkt_id and p2.pris > 0
       order by coalesce(k2.dato, p2.registrert::date) desc, p2.registrert desc limit 5) x) as snittpris
  from pakning p
  join produkt pr on pr.id = p.produkt_id
  left join kvittering k on k.id = p.kvittering_id
  where p.pris > 0
  order by p.produkt_id, coalesce(k.dato, p.registrert::date) desc, p.registrert desc;
grant select on prisminne to authenticated;
