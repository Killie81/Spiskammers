-- Onsdagspakken: Husholdning som lagerplass, forbrukssjekk, holdbarhet etter åpning,
-- sunnhetsvurdering, ukesmeny, middagsantall og varsler på telefonen.

-- ---------- 1. Husholdning som lagerplass ----------
alter table pakning drop constraint if exists pakning_sted_check;
alter table pakning add constraint pakning_sted_check check (sted in ('fryser','kjoleskap','bod','skap','skuffe','husholdning'));
alter table produkt drop constraint if exists produkt_standard_sted_check;
alter table produkt add constraint produkt_standard_sted_check check (standard_sted in ('fryser','kjoleskap','bod','skap','skuffe','husholdning'));

create or replace function finn_eller_lag_produkt(
  p_navn text, p_merke text, p_ean text, p_kategori text,
  p_mengde numeric, p_enhet text, p_sted text
) returns uuid
language plpgsql security invoker set search_path = public as $$
declare h uuid := min_husstand(); pid uuid;
  sted text := case when p_sted in ('fryser','kjoleskap','bod','skap','skuffe','husholdning') then p_sted end;
begin
  if h is null then raise exception 'Ingen husstand'; end if;
  if nullif(p_ean,'') is not null then
    select id into pid from produkt where husstand_id = h and ean = p_ean;
  end if;
  if pid is null then
    select id into pid from produkt
      where husstand_id = h and lower(navn) = lower(p_navn) and (ean is null or nullif(p_ean,'') is null)
      limit 1;
  end if;
  if pid is null then
    insert into produkt(husstand_id, navn, merke, ean, kategori, pakning_mengde, pakning_enhet, standard_sted)
    values (h, p_navn, p_merke, nullif(p_ean,''), p_kategori, p_mengde,
            case when p_enhet in ('ml','g','stk') then p_enhet end, sted)
    returning id into pid;
  else
    update produkt set
      merke = coalesce(merke, p_merke),
      kategori = coalesce(kategori, p_kategori),
      pakning_mengde = coalesce(pakning_mengde, p_mengde),
      pakning_enhet = coalesce(pakning_enhet, case when p_enhet in ('ml','g','stk') then p_enhet end),
      standard_sted = coalesce(sted, standard_sted)
    where id = pid;
  end if;
  return pid;
end $$;

-- ---------- Vurderinger per produkt (fylles av Claude i bakgrunnen) ----------
alter table produkt add column if not exists forbruksvare boolean not null default false;  -- vaskemiddel, folie, tørkerull …
alter table produkt add column if not exists apnet_dager integer;                          -- holdbarhet etter åpning
alter table produkt add column if not exists prosessering text;                            -- ravare | bearbeidet | ultra
alter table produkt add column if not exists proteinrik boolean;
alter table produkt add column if not exists sunnere_alt text;                             -- forslag til sunnere bytte
alter table produkt add column if not exists vurdert timestamptz;
alter table produkt drop constraint if exists produkt_prosessering_check;
alter table produkt add constraint produkt_prosessering_check check (prosessering is null or prosessering in ('ravare','bearbeidet','ultra'));

update produkt set forbruksvare = true
where lower(navn) ~ '(oppvask|maskinoppvask|vaskemiddel|tøymykner|skyllemiddel|omo|zalo|jif|klut|tørkerull|toalettpapir|dopapir|plastpos|søppelpos|fryseposer|brødpos|matpapir|bakepapir|folie|batteri|lyspære|tannkrem|såpe|sjampo|shampo|bleie|kaffefilter|oppvaskbørste|svamp|stearinlys|tørrmopp|våtromsmopp)';

-- Lagervisningen får åpningsholdbarhet og forbruksvare-merket (lagt til sist).
create or replace view lager with (security_invoker = true) as
  select p.id, p.sted, p.andel, p.holdbarhet, p.dato_type, p.apnet, p.registrert, p.pris,
         pr.id as produkt_id, pr.navn, pr.merke, pr.ean, pr.kategori, pr.pakning_mengde, pr.pakning_enhet,
         coalesce(b.vekt_g, pr.emballasje_g) as tara_g,
         coalesce(p.innhold_g, case when pr.pakning_enhet in ('g','ml') then pr.pakning_mengde end) as netto_g,
         b.navn as beholder,
         pr.stykkvis,
         p.apnet_av,
         pr.apnet_dager,
         pr.forbruksvare
  from pakning p
  join produkt pr on pr.id = p.produkt_id
  left join beholder b on b.id = pr.beholder_id
  where p.status = 'aktiv';
grant select on lager to authenticated;

-- ---------- 3. Forbrukssjekk før handledagen ----------
create table if not exists forbruk_sjekket (
  husstand_id uuid not null references husstand(id) on delete cascade,
  produkt_id  uuid not null references produkt(id) on delete cascade,
  sjekket     date not null default current_date,
  primary key (husstand_id, produkt_id)
);
alter table forbruk_sjekket enable row level security;
drop policy if exists forbruk_sjekket_egen on forbruk_sjekket;
create policy forbruk_sjekket_egen on forbruk_sjekket for all
  using (husstand_id = min_husstand()) with check (husstand_id = min_husstand());
grant select, insert, update, delete on forbruk_sjekket to authenticated;

-- Forbruksvarer det er lenge siden dere kjøpte: lenger enn 80 % av vanlig kjøpsintervall,
-- eller fire uker hvis varen bare er kjøpt én gang. Ikke det som står på listen, eller er sjekket siste uke.
create or replace function forbrukssjekk_for(p_h uuid)
returns table (produkt_id uuid, navn text, sist_kjopt date, dager integer, intervall integer, i_lager numeric)
language sql security definer set search_path = public stable as $$
  with kjop as (
    select distinct p.produkt_id, p.registrert::date as dato
    from pakning p join produkt pr on pr.id = p.produkt_id
    where p.husstand_id = p_h and (pr.forbruksvare or pr.standard_sted = 'husholdning')
  ), steg as (
    select produkt_id, dato, dato - lag(dato) over (partition by produkt_id order by dato) as d from kjop
  ), per as (
    select produkt_id, max(dato) as sist,
           percentile_cont(0.5) within group (order by d) filter (where d is not null) as median
    from steg group by produkt_id
  )
  select pr.id, pr.navn, per.sist, (current_date - per.sist)::int, round(per.median)::int,
         (select round(sum(l.andel), 2) from pakning l where l.produkt_id = pr.id and l.status = 'aktiv')
  from per join produkt pr on pr.id = per.produkt_id
  where (current_date - per.sist) >= coalesce(per.median * 0.8, 28)
    and not exists (select 1 from handleliste_vare h where h.husstand_id = p_h and h.status = 'aktiv'
                    and (h.produkt_id = pr.id or lower(h.navn) = lower(pr.navn)))
    and not exists (select 1 from forbruk_sjekket s where s.husstand_id = p_h and s.produkt_id = pr.id
                    and s.sjekket > current_date - 6)
  order by (current_date - per.sist) desc;
$$;
revoke execute on function forbrukssjekk_for(uuid) from public, anon, authenticated;
grant execute on function forbrukssjekk_for(uuid) to service_role;

-- forbrukssjekk_for er security definer; forbrukssjekk kaller den bare for egen husstand.
create or replace function forbrukssjekk()
returns table (produkt_id uuid, navn text, sist_kjopt date, dager integer, intervall integer, i_lager numeric)
language plpgsql security definer set search_path = public stable as $$
begin
  return query select * from forbrukssjekk_for(min_husstand());
end $$;
grant execute on function forbrukssjekk() to authenticated;

create or replace function forbruk_har_nok(p_produkt uuid) returns void
language sql security invoker set search_path = public as $$
  insert into forbruk_sjekket(husstand_id, produkt_id, sjekket) values (min_husstand(), p_produkt, current_date)
  on conflict (husstand_id, produkt_id) do update set sjekket = current_date;
$$;
grant execute on function forbruk_har_nok(uuid) to authenticated;

-- ---------- 8. Middagsantall og ukesmeny ----------
-- Antall til middag per ukedag (ISO: 1 = mandag … 7 = søndag).
alter table husstand add column if not exists middag_antall jsonb not null
  default '{"1":3,"2":3,"3":3,"4":4,"5":4,"6":4,"7":4}';

create table if not exists ukesmeny (
  id          uuid primary key default gen_random_uuid(),
  husstand_id uuid not null references husstand(id) on delete cascade,
  fra         date not null,                -- første dag (handledagen)
  dager       jsonb not null default '[]',  -- [{ dato, antall, type, rett, hvorfor, fisk, ingredienser, fremgangsmate, mangler, … }]
  prep        jsonb not null default '[]',  -- søndagens prepoppgaver
  status      text not null default 'forslag' check (status in ('forslag','godkjent')),
  laget       timestamptz not null default now(),
  unique (husstand_id, fra)
);
alter table ukesmeny enable row level security;
drop policy if exists ukesmeny_egen on ukesmeny;
create policy ukesmeny_egen on ukesmeny for all
  using (husstand_id = min_husstand()) with check (husstand_id = min_husstand());
grant select, insert, update, delete on ukesmeny to authenticated;

-- ---------- 7. Varsler på telefonen ----------
create table if not exists push_abonnement (
  id          uuid primary key default gen_random_uuid(),
  husstand_id uuid not null references husstand(id) on delete cascade,
  endpoint    text not null unique,
  abonnement  jsonb not null,
  enhet       text,
  opprettet   timestamptz not null default now()
);
alter table push_abonnement enable row level security;
drop policy if exists push_egen on push_abonnement;
create policy push_egen on push_abonnement for all
  using (husstand_id = min_husstand()) with check (husstand_id = min_husstand());
grant select, insert, update, delete on push_abonnement to authenticated;

-- Nøkler som bare serverfunksjonen kan lese (VAPID-nøkler og cron-passord). Ingen tilgang for appen.
create table if not exists app_nokkel (navn text primary key, verdi text not null);
alter table app_nokkel enable row level security;
revoke all on app_nokkel from anon, authenticated;
insert into app_nokkel(navn, verdi) values ('cron', replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')) on conflict (navn) do nothing;

-- Hvilke varsler som er sendt, så ingenting sendes to ganger.
create table if not exists varsel_logg (
  husstand_id uuid not null references husstand(id) on delete cascade,
  type        text not null,
  dato        date not null,
  primary key (husstand_id, type, dato)
);
alter table varsel_logg enable row level security;
revoke all on varsel_logg from anon, authenticated;

-- Uttak registrert fra kokeboka («Vi lagde denne i dag») får egen metode.
alter table hendelse drop constraint if exists hendelse_metode_check;
alter table hendelse add constraint hendelse_metode_check check (metode in ('foto','strekkode','kvittering','manuelt','oppskrift'));

-- Ny holdbarhet når en pakning åpnes. Første gang lærer produktet hvor lenge det holder seg etter åpning.
create or replace function sett_apnet_dato(p_pakning uuid, p_dato date) returns void
language plpgsql security invoker set search_path = public as $$
declare v_produkt uuid;
begin
  update pakning set holdbarhet = p_dato
   where id = p_pakning and husstand_id = min_husstand()
  returning produkt_id into v_produkt;
  if v_produkt is not null and p_dato - current_date between 1 and 120 then
    update produkt set apnet_dager = p_dato - current_date where id = v_produkt and apnet_dager is null;
  end if;
end $$;
grant execute on function sett_apnet_dato(uuid, date) to authenticated;

-- Lagre Claudes vurdering av varer (prosessering, protein, forbruksvare, holdbarhet etter åpning, sunnere alternativ).
create or replace function lagre_vurdering(p_varer jsonb) returns integer
language plpgsql security invoker set search_path = public as $$
declare v jsonb; n integer := 0;
begin
  for v in select * from jsonb_array_elements(p_varer) loop
    update produkt set
      prosessering = case when v->>'prosessering' in ('ravare','bearbeidet','ultra') then v->>'prosessering' end,
      proteinrik   = coalesce((v->>'proteinrik')::boolean, false),
      forbruksvare = forbruksvare or coalesce((v->>'forbruksvare')::boolean, false),
      apnet_dager  = coalesce(apnet_dager, case when (v->>'apnet_dager') ~ '^\d+$' then (v->>'apnet_dager')::int end),
      sunnere_alt  = nullif(trim(v->>'sunnere_alt'), ''),
      vurdert      = now()
    where id = (v->>'id')::uuid and husstand_id = min_husstand();
    n := n + 1;
  end loop;
  return n;
end $$;
grant execute on function lagre_vurdering(jsonb) to authenticated;

-- Sunnhet per måned: hvor mye av innkjøpene (kroner) som er ultraprosessert eller proteinrik mat.
create or replace function sunnhet(p_maneder integer default 3)
returns table (maned date, totalt numeric, ultra numeric, protein numeric, vurdert numeric)
language sql stable security invoker set search_path = public as $$
  select date_trunc('month', p.registrert)::date,
         sum(p.pris),
         sum(p.pris) filter (where pr.prosessering = 'ultra'),
         sum(p.pris) filter (where pr.proteinrik),
         sum(p.pris) filter (where pr.prosessering is not null)
    from pakning p join produkt pr on pr.id = p.produkt_id
   where p.husstand_id = min_husstand() and p.pris > 0
     and coalesce(pr.kategori, '') <> 'ikke_mat' and p.sted <> 'husholdning'
     and p.registrert >= date_trunc('month', now()) - make_interval(months => p_maneder - 1)
   group by 1 order by 1 desc
$$;
grant execute on function sunnhet(integer) to authenticated;

-- Hver hele time spør databasen serverfunksjonen om noe skal gjøres (onsdagsmeny og varsler).
-- Funksjonen sjekker selv norsk tid og om det allerede er gjort.
create extension if not exists pg_net;
select cron.unschedule('spiskammers-varsler') where exists (select 1 from cron.job where jobname = 'spiskammers-varsler');
select cron.schedule('spiskammers-varsler', '5 * * * *', $cron$
  select net.http_post(
    url := 'https://nwiralfkxmtnujjkxvnv.supabase.co/functions/v1/claude',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron', (select verdi from public.app_nokkel where navn = 'cron')),
    body := '{"modus":"cron"}'::jsonb,
    timeout_milliseconds := 150000
  )
$cron$);
