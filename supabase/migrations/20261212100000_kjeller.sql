-- Midlertidig lagringssted rundt jul: «Kjøleskap, kjeller».
alter table pakning drop constraint if exists pakning_sted_check;
alter table pakning add constraint pakning_sted_check check (sted in ('fryser','kjoleskap','kjoleskap_kjeller','bod','skap','skuffe','husholdning'));
alter table produkt drop constraint if exists produkt_standard_sted_check;
alter table produkt add constraint produkt_standard_sted_check check (standard_sted in ('fryser','kjoleskap','kjoleskap_kjeller','bod','skap','skuffe','husholdning'));

create or replace function finn_eller_lag_produkt(
  p_navn text, p_merke text, p_ean text, p_kategori text,
  p_mengde numeric, p_enhet text, p_sted text
) returns uuid
language plpgsql security invoker set search_path = public as $$
declare h uuid := min_husstand(); pid uuid;
  sted text := case when p_sted in ('fryser','kjoleskap','kjoleskap_kjeller','bod','skap','skuffe','husholdning') then p_sted end;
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
