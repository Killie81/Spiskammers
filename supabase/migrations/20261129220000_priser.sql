-- Priser fra Kassalapp: hvilken butikk er billigst for handlelisten?

-- Butikkene husstanden handler i (valgt blant butikkene i 9300 og 9303), og bonusen dere får.
alter table husstand add column if not exists butikker jsonb not null default '[]';
alter table husstand add column if not exists trumf_prosent numeric not null default 1;
alter table husstand add column if not exists coop_prosent numeric not null default 5;
-- Siste sammenligning: { "tid": ..., "kjeder": [{ "kjede", "sum", "netto", "dekning" }], "valgt": "kiwi" }
alter table husstand add column if not exists prisvalg jsonb;

-- Priser per kjede for varen på listen: { "kiwi": { "pris": 21.9, "navn": "Tine Lettmelk 1 l" }, ... }
alter table handleliste_vare add column if not exists priser jsonb;
alter table handleliste_vare add column if not exists pris_ean text;

-- Når en vare uten strekkode er slått opp på navn, huskes varen som ble valgt.
alter table produkt add column if not exists kassal_ean text;
