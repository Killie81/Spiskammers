-- Handlelisten: fjernede varer kommer ikke tilbake før neste handledag, og hjemmelagde retter foreslås ikke.
-- (Første versjon fjernet også vanlige varer uten pris; de ble lagt tilbake samme dag.)

-- Når en vare ble fjernet fra listen.
alter table handleliste_vare add column if not exists fjernet_tid timestamptz;
create or replace function merk_fjernet() returns trigger
language plpgsql as $$
begin
  if new.status = 'fjernet' and old.status is distinct from 'fjernet' then new.fjernet_tid := now(); end if;
  if new.status = 'aktiv' then new.fjernet_tid := null; end if;
  return new;
end $$;
drop trigger if exists handleliste_fjernet on handleliste_vare;
create trigger handleliste_fjernet before update of status on handleliste_vare
  for each row execute function merk_fjernet();

-- Varer familien har bedt om å aldri få foreslått.
alter table produkt add column if not exists aldri_foreslaa boolean not null default false;

-- Siste gang listen ble laget på handledagen (norsk tid). Det som er fjernet etter dette, holdes borte.
create or replace function siste_handletid(p_h uuid) returns timestamptz
language sql stable security definer set search_path = public as $$
  with h as (select coalesce(handledag, 4) as dag, coalesce(handletime, 14) as time from husstand where id = p_h),
  nå as (select (now() at time zone 'Europe/Oslo') as t)
  select ((date_trunc('day', nå.t)
          - make_interval(days => ((extract(isodow from nå.t)::int - h.dag + 7) % 7))
          + make_interval(hours => h.time)
          - case when ((extract(isodow from nå.t)::int - h.dag + 7) % 7) = 0 and extract(hour from nå.t) < h.time
                 then interval '7 days' else interval '0' end) at time zone 'Europe/Oslo')
  from h, nå;
$$;
revoke execute on function siste_handletid(uuid) from public, anon, authenticated;

-- Hjemmelaget rett: kategori «hjemmelaget», «hjemmelaget» i navnet, eller et rettnavn som «Lammelår med poteter og tomat»
-- for en vare som aldri er kjøpt (ingen strekkode, pris eller kvittering).
create or replace function er_hjemmelaget(p_produkt uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(pr.kategori, '') = 'hjemmelaget' or pr.navn ~* 'hjemme(laget|lagd|bakt)'
      or (pr.navn ~* '\smed\s.+(\sog\s|,)' and pr.ean is null
          and not exists (select 1 from pakning pk where pk.produkt_id = pr.id and (pk.pris > 0 or pk.kvittering_id is not null)))
  from produkt pr where pr.id = p_produkt;
$$;
revoke execute on function er_hjemmelaget(uuid) from public, anon, authenticated;

-- Listen lages på nytt.
-- p_ny_uke = true (handledagen): gamle, ikke avkryssede forslag erstattes.
-- p_ny_uke = false («Oppdater forslag»): bare det som mangler legges til; ingenting slettes, endringer beholdes.
create or replace function oppdater_handleliste(p_h uuid, p_ny_uke boolean) returns integer
language plpgsql security definer set search_path = public as $$
declare n integer := 0; m integer; fra timestamptz := siste_handletid(p_h);
begin
  if p_ny_uke then
    delete from handleliste_vare
    where husstand_id = p_h and status = 'aktiv' and kilde in ('forslag','fast') and not avkrysset;
  end if;

  -- Faste varer, med mindre de er fjernet siden forrige handledag.
  insert into handleliste_vare(husstand_id, produkt_id, navn, antall, avdeling, kilde, begrunnelse)
  select p_h, pr.id, pr.navn, pr.fast_antall, coalesce(pr.kategori, 'annet'), 'fast', 'Fast vare'
  from produkt pr
  where pr.husstand_id = p_h and pr.fast
    and not exists (select 1 from handleliste_vare v where v.husstand_id = p_h and v.status = 'aktiv'
                    and (v.produkt_id = pr.id or lower(v.navn) = lower(pr.navn)))
    and not exists (select 1 from handleliste_vare v where v.husstand_id = p_h and v.status = 'fjernet'
                    and coalesce(v.fjernet_tid, v.opprettet) > fra and (v.produkt_id = pr.id or lower(v.navn) = lower(pr.navn)));
  get diagnostics m = row_count; n := n + m;

  -- Forslag ut fra forbruket. Ikke hjemmelagde retter,
  -- ikke varer merket «aldri foreslå», og ikke det som er fjernet siden forrige handledag.
  insert into handleliste_vare(husstand_id, produkt_id, navn, antall, avdeling, kilde, begrunnelse)
  select p_h, f.produkt_id, f.navn, f.antall, coalesce(f.kategori, 'annet'), 'forslag', f.begrunnelse
  from beregn_forslag(p_h) f
  join produkt pr on pr.id = f.produkt_id
  where not pr.aldri_foreslaa
    and not er_hjemmelaget(pr.id)
    and not exists (select 1 from handleliste_vare v where v.husstand_id = p_h and v.status = 'aktiv'
                    and (v.produkt_id = f.produkt_id or lower(v.navn) = lower(f.navn)))
    and not exists (select 1 from handleliste_vare v where v.husstand_id = p_h and v.status = 'fjernet'
                    and coalesce(v.fjernet_tid, v.opprettet) > fra and (v.produkt_id = f.produkt_id or lower(v.navn) = lower(f.navn)));
  get diagnostics m = row_count; n := n + m;

  update husstand set liste_oppdatert = now() where id = p_h;
  return n;
end $$;
revoke execute on function oppdater_handleliste(uuid, boolean) from public, anon, authenticated;

-- Den gamle (brukes av torsdagsjobben) lager ny uke.
create or replace function oppdater_handleliste(p_h uuid) returns integer
language sql security definer set search_path = public as $$ select oppdater_handleliste(p_h, true) $$;

-- Knappen «Oppdater forslag»: legger bare til det som mangler.
create or replace function oppdater_min_handleliste() returns integer
language plpgsql security definer set search_path = public as $$
declare h uuid := min_husstand();
begin
  if h is null then raise exception 'Ingen husstand'; end if;
  return oppdater_handleliste(h, false);
end $$;

-- «Ikke foreslå denne igjen» fra handlelisten.
create or replace function aldri_foreslaa(p_vare uuid) returns void
language plpgsql security invoker set search_path = public as $$
declare v handleliste_vare%rowtype;
begin
  select * into v from handleliste_vare where id = p_vare and husstand_id = min_husstand();
  if v.id is null then raise exception 'Fant ikke varen'; end if;
  update produkt set aldri_foreslaa = true, fast = false
   where husstand_id = v.husstand_id and (id = v.produkt_id or lower(navn) = lower(v.navn));
  update handleliste_vare set status = 'fjernet' where id = p_vare;
end $$;
grant execute on function aldri_foreslaa(uuid), oppdater_min_handleliste() to authenticated;

-- De hjemmelagde rettene som allerede er foreslått, tas bort fra listen nå.
update handleliste_vare v set status = 'fjernet'
 where v.status = 'aktiv' and v.kilde = 'forslag' and not v.avkrysset and v.produkt_id is not null and er_hjemmelaget(v.produkt_id);
