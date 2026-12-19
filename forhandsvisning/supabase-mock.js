// Kun for lokal forhåndsvisning med eksempeldata. Brukes ikke i appen som publiseres.
const d = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const LAGER = [
  { id: '1', produkt_id: 'p1', sted: 'kjoleskap', andel: 0.6, holdbarhet: d(1), dato_type: 'siste_forbruksdag', apnet: d(-2), navn: 'Lettmelk', merke: 'Tine', pakning_mengde: 1000, pakning_enhet: 'ml' },
  { id: '2', produkt_id: 'p2', sted: 'kjoleskap', andel: 1, holdbarhet: d(2), dato_type: 'siste_forbruksdag', apnet: null, navn: 'Kjøttdeig', merke: 'Gilde', pakning_mengde: 400, pakning_enhet: 'g' },
  { id: '3', produkt_id: 'p3', sted: 'kjoleskap', andel: 0.35, holdbarhet: d(4), dato_type: 'best_for', apnet: d(-5), navn: 'Norvegia', merke: 'Tine', pakning_mengde: 500, pakning_enhet: 'g' },
  { id: '4', produkt_id: 'p4', sted: 'fryser', andel: 1, holdbarhet: d(120), dato_type: 'best_for', apnet: null, navn: 'Laksefilet', merke: 'Lerøy', pakning_mengde: 500, pakning_enhet: 'g' },
  { id: '5', produkt_id: 'p5', sted: 'skap', andel: 0.25, holdbarhet: d(240), dato_type: 'best_for', apnet: d(-30), navn: 'Havregryn', merke: 'Axa', pakning_mengde: 1000, pakning_enhet: 'g' },
  { id: '9', produkt_id: 'p9', sted: 'skap', andel: 1, holdbarhet: d(300), dato_type: 'best_for', apnet: null, navn: 'Jasminris', merke: 'Toro', pakning_mengde: 1000, pakning_enhet: 'g' },
  { id: '10', produkt_id: 'p9', sted: 'skap', andel: 1, holdbarhet: d(280), dato_type: 'best_for', apnet: null, navn: 'Jasminris', merke: 'Toro', pakning_mengde: 1000, pakning_enhet: 'g' },
  { id: '11', produkt_id: 'p9', sted: 'skap', andel: 1, holdbarhet: d(320), dato_type: 'best_for', apnet: null, navn: 'Jasminris', merke: 'Toro', pakning_mengde: 1000, pakning_enhet: 'g' },
  { id: '6', produkt_id: 'p6', sted: 'bod', andel: 1, holdbarhet: d(60), dato_type: 'best_for', apnet: null, navn: 'Pepsi Max 1,5 l', merke: 'Pepsi', pakning_mengde: 1500, pakning_enhet: 'ml' },
  { id: '7', produkt_id: 'p7', sted: 'skuffe', andel: 0.8, holdbarhet: d(6), dato_type: 'anslag', apnet: null, navn: 'Gulrøtter', merke: null, pakning_mengde: 750, pakning_enhet: 'g' },
  { id: '8', produkt_id: 'p8', sted: 'kjoleskap', andel: 0.9, holdbarhet: null, dato_type: null, apnet: d(-1), navn: 'Lapskaus, 4 porsjoner', merke: null, pakning_mengde: null, pakning_enhet: 'stk' },
];
const HL = [
  { id: 'h1', navn: 'Lettmelk', antall: 4, avdeling: 'meieri', kilde: 'forslag', begrunnelse: 'Bruker ca. 3,0 pk/uke, nok til 1 d', avkrysset: true, status: 'aktiv' },
  { id: 'h2', navn: 'Agurk', antall: 1, avdeling: 'frukt_gront', kilde: 'forslag', begrunnelse: 'Bruker ca. 1,0 pk/uke, nok til 7 d · ofte kastet, foreslår mindre', avkrysset: false, status: 'aktiv' },
  { id: 'h3', navn: 'Bananer', antall: 6, avdeling: 'frukt_gront', kilde: 'manuell', begrunnelse: null, avkrysset: true, status: 'aktiv' },
  { id: 'h4', navn: 'Kaffe', antall: 1, avdeling: 'torrvarer', kilde: 'fast', begrunnelse: 'Fast vare', avkrysset: false, status: 'aktiv' },
  { id: 'h5', navn: 'Smør', antall: 1, avdeling: 'meieri', kilde: 'forslag', begrunnelse: 'Snart tom', avkrysset: false, status: 'aktiv' },
  { id: 'h6', navn: 'Kyllingfilet', antall: 2, avdeling: 'kjott', kilde: 'manuell', begrunnelse: null, avkrysset: false, status: 'aktiv' },
  { id: 'h9', navn: 'Sitroner', antall: 2, avdeling: 'frukt_gront', kilde: 'oppskrift', begrunnelse: 'Ukesmeny: fre, man', avkrysset: false, status: 'aktiv' },
  { id: 'h10', navn: 'Sukker', antall: 1, avdeling: 'torrvarer', kilde: 'manuell', begrunnelse: null, avkrysset: false, status: 'aktiv' },
  { id: 'h11', navn: 'Lettmelk', antall: 2, avdeling: 'meieri', kilde: 'manuell', begrunnelse: null, avkrysset: false, status: 'aktiv' },
  { id: 'h12', navn: 'Banan', antall: 2, avdeling: 'frukt_gront', kilde: 'manuell', begrunnelse: 'Julehandel', avkrysset: false, status: 'aktiv' },
  { id: 'h13', navn: 'Bananer', antall: 5, avdeling: 'frukt_gront', kilde: 'manuell', begrunnelse: null, avkrysset: false, status: 'aktiv' },
  { id: 'h14', navn: 'Sitron', antall: 1, avdeling: 'frukt_gront', kilde: 'manuell', begrunnelse: null, avkrysset: false, status: 'aktiv' },
  { id: 'h8', navn: 'Grandiosa', antall: 1, avdeling: 'frossen', kilde: 'manuell', begrunnelse: null, avkrysset: false, status: 'aktiv', produkt: { prosessering: 'ultra', sunnere_alt: 'Hjemmelaget pizza med fullkornsbunn' } },
  { id: 'h7', navn: 'Tørkerull', antall: 1, avdeling: 'ikke_mat', kilde: 'manuell', begrunnelse: null, avkrysset: false, status: 'aktiv' },
];
for (let i = 0; i < 5; i++) LAGER.push({ id: `b${i}`, produkt_id: 'pb', sted: 'bod', andel: 1, holdbarhet: d(4 + i % 2), dato_type: 'anslag', apnet: null, navn: 'Bananer', merke: null, pakning_mengde: 1, pakning_enhet: 'stk', stykkvis: true });
LAGER.push({ id: 'k1', produkt_id: 'pk', sted: 'skap', andel: 1, holdbarhet: d(90), dato_type: 'best_for', apnet: null, navn: 'Kvikk Lunsj', merke: 'Freia', pakning_mengde: 47, pakning_enhet: 'g' });
LAGER.push({ id: 'k2', produkt_id: 'pg', sted: 'skap', andel: 0.5, holdbarhet: d(60), dato_type: 'best_for', apnet: d(-1), apnet_av: 'Ola', navn: 'Smågodt', merke: null, pakning_mengde: 300, pakning_enhet: 'g' });
LAGER.push({ id: 'l1', produkt_id: 'pl', sted: 'kjoleskap', andel: 1, holdbarhet: d(40), dato_type: 'best_for', apnet: null, apnet_dager: 4, navn: 'Leverpostei', merke: 'Stabburet', pakning_mengde: 250, pakning_enhet: 'g' });
LAGER.push({ id: 'v1', produkt_id: 'pv', sted: 'husholdning', andel: 0.5, holdbarhet: null, dato_type: null, apnet: d(-20), navn: 'Oppvasktabletter', merke: 'Finish', pakning_mengde: 40, pakning_enhet: 'stk', forbruksvare: true });
for (let i = 0; i < 3; i++) LAGER.push({ id: `s${i}`, produkt_id: 'ps', sted: 'kjoleskap', andel: 1, holdbarhet: d(12), dato_type: 'anslag', apnet: null, navn: 'Sitroner', merke: null, pakning_mengde: 1, pakning_enhet: 'stk', stykkvis: true });
LAGER.push({ id: 'su1', produkt_id: 'psu', sted: 'skap', andel: 0.5, holdbarhet: null, dato_type: null, apnet: d(-9), navn: 'Sukker', merke: 'Dansukker', pakning_mengde: 1000, pakning_enhet: 'g' });
LAGER.push({ id: 'su2', produkt_id: 'psu', sted: 'bod', andel: 1, holdbarhet: null, dato_type: null, apnet: null, navn: 'Sukker', merke: 'Dansukker', pakning_mengde: 1000, pakning_enhet: 'g' });
LAGER.push({ id: 'kj1', produkt_id: 'pkj', sted: 'kjoleskap_kjeller', andel: 1, holdbarhet: d(8), dato_type: 'siste_forbruksdag', apnet: null, navn: 'Ribbe', merke: null, pakning_mengde: 2500, pakning_enhet: 'g' });
for (let i = 0; i < 3; i++) LAGER.push({ id: `pm${i}`, produkt_id: 'p6', sted: 'bod', andel: 1, holdbarhet: d(120), dato_type: 'best_for', apnet: null, navn: 'Pepsi Max 1,5 l', merke: 'Pepsi', pakning_mengde: 1500, pakning_enhet: 'ml' });
const KAT = {"Pepsi Max 1,5 l": "drikke", "Ribbe": "kjott", "Sukker": "torrvarer", "Sitroner": "frukt_gront", "Leverpostei": "palegg", "Oppvasktabletter": "ikke_mat", "Lettmelk": "meieri", "Kjøttdeig": "kjott", "Norvegia": "meieri", "Laksefilet": "fisk", "Havregryn": "torrvarer", "Jasminris": "torrvarer", "Pepsi Max 1,5 l": "drikke", "Gulrøtter": "frukt_gront", "Lapskaus, 4 porsjoner": "hjemmelaget", "Bananer": "frukt_gront", "Kvikk Lunsj": "sotsaker", "Smågodt": "sotsaker"};
LAGER.forEach((p) => { p.kategori = KAT[p.navn] || 'annet'; });
LAGER.forEach((p) => { p.tara_g = p.navn === 'Lettmelk' ? 32 : null; p.netto_g = p.pakning_mengde; });
const KURV = [
  { id: 'kv1', handleliste_id: 'h1', navn: 'Lettmelk', merke: 'Tine', pakning_mengde: 1, pakning_enhet: 'l', holdbarhet: d(9), lagringssted: 'kjoleskap', antall: 4, status: 'i_kurv' },
  { id: 'kv2', handleliste_id: null, navn: 'Kvikk Lunsj 3-pk', merke: 'Freia', pakning_mengde: 141, pakning_enhet: 'g', holdbarhet: d(200), lagringssted: 'skap', antall: 1, status: 'i_kurv' },
];
const OPPSKRIFTER = [
  { id: 'o1', navn: 'Taco', porsjoner: 4, tid_min: 30, favoritt: true, antall_laget: 6, beskrivelse: 'Fredagstaco med hjemmelaget krydder.',
    ingredienser: [{ navn: 'kjøttdeig', mengde: 400, enhet: 'g' }, { navn: 'tortillalefser', mengde: 8, enhet: 'stk' }, { navn: 'rømme', mengde: 3, enhet: 'dl' },
      { navn: 'agurk', mengde: 1, enhet: 'stk' }, { navn: 'revet ost', mengde: 200, enhet: 'g' }, { navn: 'salt', basis: true }],
    fremgangsmate: ['Brun kjøttdeigen i en stekepanne.', 'Tilsett krydder og litt vann, og la det småkoke i 5 minutter.', 'Varm lefsene og sett frem tilbehøret.'] },
  { id: 'o2', navn: 'Laks i ovn med poteter', porsjoner: 4, tid_min: 40, favoritt: true, antall_laget: 2,
    ingredienser: [{ navn: 'laksefilet', mengde: 600, enhet: 'g' }, { navn: 'poteter', mengde: 1, enhet: 'kg' }, { navn: 'brokkoli', mengde: 1, enhet: 'stk' }],
    fremgangsmate: ['Kok potetene.', 'Stek laksen i ovnen på 200 grader i 15 minutter.'] },
  { id: 'o3', navn: 'Lapskaus', porsjoner: 6, tid_min: 90, favoritt: false, antall_laget: 0,
    ingredienser: [{ navn: 'svinekjøtt', mengde: 600, enhet: 'g' }, { navn: 'poteter', mengde: 1, enhet: 'kg' }, { navn: 'gulrot', mengde: 3, enhet: 'stk' }, { navn: 'løk', mengde: 1, enhet: 'stk' }],
    fremgangsmate: ['Skjær alt i terninger og kok i 1 time.'] },
];
const torsdag = (() => { const t = new Date(); const g = (4 - (t.getDay() || 7) + 7) % 7 || 7; return g; })();
const MENY = [
  ['ferdig', 4, 'Lapskaus fra fryseren', 'Ferdig prepet – bare varm opp', false],
  ['middag', 4, 'Ovnsbakt laks med rotgrønnsaker', 'Bruker laksen i fryseren og gulrøttene som snart går ut', true],
  ['middag', 4, 'Kyllinggryte med kikerter og ris', 'Proteinrik og mettende, ris har dere nok av', false],
  ['sondag', 4, 'Langtidsstekt svinenakke med rødkål', 'Søndagsmiddag mens dere prepper uka', false],
  ['middag', 3, 'Torsk med smørdampede grønnsaker', 'Rask hverdagsfisk på 25 minutter', true],
  ['middag', 3, 'Rester av svinenakke i wraps', 'Bruker søndagssteken, klar på 15 minutter', false],
  ['middag', 3, 'Linsesuppe med egg og grovbrød', 'Preppet søndag, bare varm opp', false],
].map(([type, antall, rett, hvorfor, fisk], i) => ({ dato: d(torsdag + i), type, antall, rett, hvorfor, fisk, porsjoner: antall, tid_min: 30,
  ingredienser: [{ navn: fisk ? 'laksefilet' : 'kjøttdeig', mengde: 500, enhet: 'g' }, { navn: 'gulrøtter', mengde: 4, enhet: 'stk' }, { navn: 'salt', basis: true }],
  fremgangsmate: ['Forvarm ovnen til 200 grader.', 'Stek i 20 minutter.'], mangler: i % 2 ? ['Brokkoli', 'Sitron'] : ['Brokkoli'] }));
const DATA = { ukesmeny: [{ id: 'u1', fra: d(torsdag), status: 'forslag', dager: MENY, prep: [{ oppgave: 'Kok en stor gryte linsesuppe', til: 'onsdag' }, { oppgave: 'Kok ris og kylling til tre lunsjbokser', til: 'man–ons' }] }], prisminne: [{ produkt_id: 'x1', navn: 'Agurk', kategori: 'frukt_gront', siste_pris: 19.9, kilopris: null, butikk: 'Extra Finnsnes', dato: '2026-11-28' }, { produkt_id: 'x2', navn: 'Kyllingfilet', kategori: 'kjott', siste_pris: 109.9, kilopris: 157.0, butikk: 'Kiwi', dato: '2026-11-26' }, { produkt_id: 'x3', navn: 'Tørkerull', kategori: 'ikke_mat', siste_pris: 54.9, kilopris: null, butikk: 'Rema 1000', dato: '2026-11-20' }], handleliste_mal: [{ id: 'm1', navn: 'Jul', varer: [{ navn: 'Ribbe', antall: 1, avdeling: 'kjott' }, { navn: 'Seterrømme', antall: 2, avdeling: 'meieri' }] }], oppskrift: OPPSKRIFTER, kurv_vare: KURV, produkt: [], beholder: [{ id: 'b1', navn: 'Krydderglass', vekt_g: 85 }, { id: 'b2', navn: 'Glassboks 1 l', vekt_g: 410 }], lager: LAGER, handleliste_vare: HL, unormal_uke: [{ uke: '2026-11-16' }], husstand: [{ id: 'h', navn: 'Hjemme', glass_ml: 300, handledag: 4, handletime: 14, personer: ['Kari', 'Ola', 'Nora', 'Per'], trumf_prosent: 1, coop_prosent: 5, butikker: [{ id: 1, navn: 'Kiwi Finnsnes', kjede: 'kiwi' }, { id: 2, navn: 'Rema 1000 Finnsnes', kjede: 'rema_1000' }, { id: 3, navn: 'Extra Finnsnes', kjede: 'coop_extra' }], prisvalg: null }],
  utgift: [{ type: 'pose', belop: 4.5, antall: 1 }, { type: 'pose', belop: 9, antall: 2 }, { type: 'pant', belop: 6 }], hendelse: [{ id: 'a' }, { id: 'b' }] };
const kjede = (tabell) => { const svar = { data: DATA[tabell] || [], error: null };
  const k = new Proxy({}, { get: (_, p) => p === 'then' ? (r) => r(svar) : p === 'single' ? () => Promise.resolve({ data: (DATA[tabell] || [])[0], error: null }) : () => k });
  return k; };
export const konfigurert = true;
export const supabase = {
  auth: { getSession: async () => ({ data: { session: { user: { id: 'u' } } } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }), signOut: async () => {} },
  from: kjede,
};
export async function rpc(navn, a) {
  if (navn === 'forbrukssjekk') return [{ produkt_id: 'pv', navn: 'Oppvasktabletter Finish', dager: 34, intervall: 30, i_lager: 0.5 }, { produkt_id: 'pw', navn: 'Omo Color', dager: 61, intervall: 45, i_lager: 0 }];
  if (navn === 'sunnhet') return [{ maned: d(0), totalt: 4200, ultra: 760, protein: 1450, vurdert: 3900 }, { maned: d(-30), totalt: 5100, ultra: 1180, protein: 1300, vurdert: 4600 }]; if (navn === 'ta_ut_stk') return Array.from({ length: a.p_antall }, (_, i) => `h${i}`); if (navn === 'registrer_inn') return ['x']; return navn === 'opprett_husstand' ? 'h' : null; }
export async function hentLager() { return LAGER; }
export async function spørClaude(b) {
  if (b.modus === 'uttak' && globalThis.MOCK_BANAN) return { pakning_id: 'b0', vare: 'Banan', antall_stk: 2, andel_igjen: null, grunnlag_mengde: 'To bananer' };
  if (b.modus === 'uttak') return { pakning_id: '1', vare: 'Lettmelk', andel_igjen: 0.4, vekt_g: 452, grunnlag_mengde: 'Anslått fra bildet' };
  if (b.modus === 'liste') return { varer: [
    { navn: 'Vårløk', antall: 1, avdeling: 'frukt_gront' }, { navn: 'Bananer', antall: 8, avdeling: 'frukt_gront' },
    { navn: 'Søtpotet', antall: 1, notat: '700 g', avdeling: 'frukt_gront' }, { navn: 'Seterrømme', antall: 2, avdeling: 'meieri' },
    { navn: 'Kremfløte', antall: 2, notat: 'god dato', avdeling: 'meieri' }, { navn: 'Kransekakemasse', antall: 1, notat: 'Odense grønn, 1 kg', avdeling: 'torrvarer' },
    { navn: 'Tørkede tranebær', antall: 1, notat: 'henger ofte ved grønnsakene', avdeling: 'torrvarer' }, { navn: 'Stekespade', antall: 1, avdeling: 'ikke_mat' },
    { navn: 'Lyspærer', antall: 1, avdeling: 'ikke_mat' } ] };
  if (b.modus === 'uttak_plan') return { uttak: b.pakninger.map((p) => (p.stykkvis ? { id: p.id, stk: 1 } : { id: p.id, igjen: Math.max(0, p.andel - 0.5) })) };
  if (b.modus === 'bytt_dag') return { ...MENY[1], rett: 'Fiskesuppe med reker og grønnsaker', hvorfor: 'Byttet – fortsatt fisk og raskt' };
  if (b.modus === 'ukesmeny') return DATA.ukesmeny[0];
  if (b.modus === 'klassifiser') return { varer: [] };
  if (b.modus === 'match') return { treff: b.ingredienser.map((x) => ({ i: x.i, id: (b.lagervarer.find((l) => l.navn.toLowerCase() === x.navn.toLowerCase()) || {}).id || null })) };
  if (b.modus === 'butikker') return { butikker: [
    { id: 1, navn: 'Kiwi Finnsnes', kjede: 'kiwi', adresse: 'Storgata 1, 9300 Finnsnes', postnr: '9300' },
    { id: 2, navn: 'Rema 1000 Finnsnes', kjede: 'rema_1000', adresse: 'Strandveien 2, 9300 Finnsnes', postnr: '9300' },
    { id: 3, navn: 'Extra Finnsnes', kjede: 'coop_extra', adresse: 'Sentrum, 9300 Finnsnes', postnr: '9300' },
    { id: 4, navn: 'Spar Silsand', kjede: 'spar', adresse: '9303 Silsand', postnr: '9303' }] };
  if (b.modus === 'priser') {
    const P = { kiwi: 1, rema_1000: 0.97, coop_extra: 1.03 };
    const varer = {};
    b.varer.forEach((v, i) => {
      const grunn = 20 + (i * 13) % 40;
      varer[v.id] = { ean: '70' + i, priser: Object.fromEntries(Object.entries(P).map(([k, f]) => [k, { pris: Math.round(grunn * f * (k === 'rema_1000' && i === 1 ? 0.7 : 1) * 10) / 10, navn: v.navn }])) };
    });
    return { varer };
  }
  if (b.modus === 'middag') return { forslag: [
    { navn: 'Kjøttdeigsaus med spagetti', hvorfor: 'Kjøttdeigen går ut i morgen.', bruker: ['Kjøttdeig'], mangler: ['spagetti'], tid_min: 30, porsjoner: 4,
      ingredienser: [{ navn: 'kjøttdeig', mengde: 400, enhet: 'g' }, { navn: 'spagetti', mengde: 400, enhet: 'g' }, { navn: 'gulrot', mengde: 2, enhet: 'stk' }, { navn: 'hermetiske tomater', mengde: 1, enhet: 'boks' }, { navn: 'salt', basis: true }],
      fremgangsmate: ['Brun kjøttdeigen.', 'Tilsett revet gulrot og tomater, og la det koke i 20 minutter.', 'Kok spagettien.'] },
    { navn: 'Laks med ovnsbakte gulrøtter', hvorfor: 'Bruker laksen og gulrøttene dere har.', bruker: ['Laksefilet', 'Gulrøtter'], mangler: [], tid_min: 35, porsjoner: 4,
      ingredienser: [{ navn: 'laksefilet', mengde: 600, enhet: 'g' }, { navn: 'gulrot', mengde: 6, enhet: 'stk' }, { navn: 'olivenolje', mengde: 2, enhet: 'ss', basis: true }],
      fremgangsmate: ['Skjær gulrøttene i staver og bak dem i 20 minutter.', 'Legg på laksen og bak 15 minutter til.'] },
    { navn: 'Lapskaus', hvorfor: 'En favoritt – dere har lapskaus i fryseren.', bruker: ['Lapskaus, 4 porsjoner'], mangler: ['flatbrød'], tid_min: 15, porsjoner: 4,
      ingredienser: [{ navn: 'lapskaus', mengde: 4, enhet: 'porsjoner' }, { navn: 'flatbrød', mengde: 1, enhet: 'pk' }], fremgangsmate: ['Tin og varm opp lapskausen.'] } ] };
  if (b.modus === 'kvittering') return { butikk: 'Rema 1000 Finnsnes', dato: d(0), total: 132.4, linjer: [
    { tekst: 'TINE LETTMELK 1L', vare: 'Lettmelk', kategori: 'meieri', antall: 4, pris: 87.6, type: 'mat', lagringssted: 'kjoleskap', holdbarhet_dager: 8, kurv_id: 'kv1', sikker: true },
    { tekst: 'AGURK', vare: 'Agurk', kategori: 'frukt_gront', antall: 1, pris: 19.9, type: 'mat', lagringssted: 'kjoleskap', holdbarhet_dager: 7, kurv_id: null, sikker: true },
    { tekst: 'BÆREPOSE', vare: 'Bærepose', antall: 1, pris: 4.5, type: 'pose' } ] };
  return { vare: 'Nugatti Original', merke: 'Orkla', kategori: 'palegg', ean: '7021010001057', pakning_mengde: 500, pakning_enhet: 'g', andel_igjen: 1, holdbarhet: null, lagringssted: 'skap', vekt_g: 521 };
}
export async function lastOppBilde() { return null; }
