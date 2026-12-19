import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase, rpc, hentLager, spørClaude } from '../supabase.js';
import { AVDELINGER, avdelingNavn, avdelingRekke, gjettAvdeling, grupper, nesteHandledag, stedNavn, beholdningTekst } from '../format.js';
import Ikon from '../deler/Ikon.jsx';
import ListeImport from '../deler/ListeImport.jsx';
import ForbruksSjekk from '../deler/ForbruksSjekk.jsx';
import ListeKontroll, { finnDobbelte, erLike } from '../deler/ListeKontroll.jsx';
import { matchMotLager, avvis } from '../oppskrift.js';
import { hentKurv, fotograferTilKurv, fjernFraKurv, kurvTekst } from '../kurv.js';
import { kr } from '../format.js';
import { sammenlign, billigereAnnetSted, kjedeNavn, erTrippelTrumf, prisHos, lagMinne, fraMinne, kiloprisFor, KILOVARER } from '../priser.js';

// Lite kameraikon på raden: bildet tas i handlevogna og leses av Claude.
function KurvFoto({ onFil, laster, etikett, stor }) {
  return (
    <label className={`hrad-foto${laster ? ' laster' : ''}`} aria-label={etikett}>
      <input type="file" accept="image/*" capture="environment" disabled={laster}
        onChange={(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) onFil(f); }} />
      {laster ? <span className="spinn" /> : <Ikon navn="kamera" størrelse={stor ? 26 : 20} />}
    </label>
  );
}

const KILDE = { forslag: 'Forslag', fast: 'Fast', manuell: 'Lagt til', oppskrift: 'Oppskrift' };

// Lagervarer som kan være samme vare: ordstammer som går igjen i navnet («Sitron» ↔ «Sitroner», «Melk» ↔ «Lettmelk»).
// Claude avgjør til slutt om det faktisk er samme vare.
const norm = (t) => t.toLowerCase().replace(/ø/g, 'o').replace(/[åä]/g, 'a').replace(/æ/g, 'ae').replace(/ö/g, 'o');
const ord = (t) => norm(t).split(/[^a-zé]+/).filter((w) => w.length >= 3)
  .map((w) => (w.length > 4 ? w.replace(/(ene|er|ar|en|e|r)$/, '') : w));
// Samme ordslutt på minst fem bokstaver: «Seterrømme» ↔ «Lettrømme».
const haler = (t) => norm(t).split(/[^a-zé]+/).filter((w) => w.length >= 6).map((w) => w.slice(-5));
function muligeILager(navn, grupperte) {
  const mine = ord(navn);
  const n = norm(navn);
  const mineHaler = haler(navn);
  return grupperte.filter((g) => {
    const l = norm(g.navn);
    return mine.some((w) => l.includes(w)) || ord(g.navn).some((w) => w.length >= 4 && n.includes(w))
      || haler(g.navn).some((h) => mineHaler.includes(h));
  }).slice(0, 12);
}

export default function Handleliste({ husstand, setHusstand, vis, gåTil }) {
  const [varer, setVarer] = useState(null);
  const [lager, setLager] = useState([]);
  const [ny, setNy] = useState('');
  const [nyAntall, setNyAntall] = useState(1);
  const [kontroll, setKontroll] = useState(false);
  const [harVi, setHarVi] = useState(null); // treff på lager før vi legger til
  const [åpen, setÅpen] = useState(null);   // rad med handlinger synlig
  const [tur, setTur] = useState(false);
  const [ferdig, setFerdig] = useState(false);
  const [oppdaterer, setOppdaterer] = useState(false);
  const [kurv, setKurv] = useState([]);
  const [laster, setLaster] = useState({}); // rad-id (eller 'ekstra') → bildet leses
  const [henterPriser, setHenterPriser] = useState(false);
  const [importerer, setImporterer] = useState(false);
  const [minne, setMinne] = useState(null); // det dere betalte sist
  useEffect(() => { supabase.from('prisminne').select('*').then(({ data }) => setMinne(lagMinne(data))); }, []);

  const last = useCallback(async () => {
    const [{ data, error }, l, k] = await Promise.all([
      supabase.from('handleliste_vare').select('*, produkt:produkt_id(ean, kassal_ean, prosessering, sunnere_alt)').eq('status', 'aktiv').order('opprettet'),
      hentLager().catch(() => []),
      hentKurv().catch(() => []),
    ]);
    if (error) vis(error.message); else setVarer(data);
    setLager(l);
    setKurv(k);
  }, [vis]);

  useEffect(() => {
    last();
    const påFokus = () => { if (document.visibilityState === 'visible') last(); };
    document.addEventListener('visibilitychange', påFokus);
    return () => document.removeEventListener('visibilitychange', påFokus);
  }, [last]);

  // «Dere har allerede»: Claude sjekker varene på listen mot lageret (ikke bare navnelikhet,
  // så sitronsaft er ikke sitron). Under 15 % igjen regnes som brukt opp. Svaret huskes til lageret endrer seg.
  const [iLager, setILager] = useState({});
  useEffect(() => {
    if (!varer?.length || !lager.length) { setILager({}); return undefined; }
    const kandidater = varer.filter((v) => !v.avkrysset && v.kontroll !== 'ikke_pa_kvittering');
    const grupperte = grupper(lager).filter((p) => Number(p.andel) >= 0.15 || (p.antall || 1) > 1);
    if (!kandidater.length || !grupperte.length) { setILager({}); return undefined; }
    let aktiv = true;
    const t = setTimeout(async () => {
      // Bare varer med en mulig kandidat i lageret sjekkes, og bare mot de kandidatene, 20 varer om gangen.
      const medKandidat = kandidater.map((v) => ({ v, mulige: muligeILager(v.navn, grupperte) })).filter((x) => x.mulige.length);
      const funnet = {};
      for (let i = 0; i < medKandidat.length && aktiv; i += 20) {
        const bit = medKandidat.slice(i, i + 20);
        const lagerBit = [...new Map(bit.flatMap((x) => x.mulige).map((g) => [g.id, g])).values()];
        try {
          const treff = await matchMotLager(bit.map((x) => ({ navn: x.v.avdeling === 'frukt_gront' && !/fersk/i.test(x.v.navn) ? `${x.v.navn} (frukt og grønt)` : x.v.navn })), lagerBit, spørClaude);
          bit.forEach((x, n) => { if (treff[n]) funnet[x.v.id] = treff[n]; });
          if (aktiv) setILager({ ...funnet });
        } catch { /* prøv neste bit */ }
      }
      if (aktiv) setILager({ ...funnet });
    }, 800);
    return () => { aktiv = false; clearTimeout(t); };
  }, [varer, lager]);
  const lagerTekst = (g) => `${g.navn} – ${beholdningTekst(lager, g.produkt_id)}`;
  const ikkeSamme = (v) => { avvis(v.navn, iLager[v.id].navn); avvis(`${v.navn} (frukt og grønt)`, iLager[v.id].navn); setILager((m) => { const x = { ...m }; delete x[v.id]; return x; }); };

  const endre = (id, felt) => setVarer((vs) => vs.map((v) => (v.id === id ? { ...v, ...felt } : v)));

  async function oppdater(id, felt) {
    endre(id, felt);
    const { error } = await supabase.from('handleliste_vare').update(felt).eq('id', id);
    if (error) { vis(`Kunne ikke lagre: ${error.message}`); last(); }
  }

  // ---------- Priser: hvilken av butikkene våre er billigst for listen? ----------
  const kjeder = [...new Set((husstand.butikker || []).map((b) => b.kjede))];
  const handledato = (() => { const d = nesteHandledag(husstand.handledag ?? 4, husstand.handletime ?? 14); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
  const prisvalg = husstand.prisvalg || null;
  const valgtKjede = prisvalg?.valgt && kjeder.includes(prisvalg.valgt) ? prisvalg.valgt : null;
  const butikkNavn = (k) => (husstand.butikker || []).find((b) => b.kjede === k)?.navn || kjedeNavn(k);

  async function lagrePrisvalg(pv) {
    setHusstand({ ...husstand, prisvalg: pv });
    const { error } = await supabase.from('husstand').update({ prisvalg: pv }).eq('id', husstand.id);
    if (error) vis(`Kunne ikke lagre butikkvalget: ${error.message}`);
  }

  async function sammenlignPriser() {
    if (!varer?.length) return;
    setHenterPriser(true);
    try {
      const r = await spørClaude({
        modus: 'priser',
        varer: varer.map((v) => ({ id: v.id, navn: v.navn, ean: v.produkt?.ean || v.produkt?.kassal_ean || v.pris_ean || null })),
      });
      const nye = varer.map((v) => (r.varer?.[v.id] ? { ...v, priser: r.varer[v.id].priser, pris_ean: r.varer[v.id].ean } : v));
      setVarer(nye);
      // Lagre prisene på radene, og husk hvilken vare et navn ble slått opp som.
      await Promise.all(nye.filter((v) => r.varer?.[v.id]).map((v) => Promise.all([
        supabase.from('handleliste_vare').update({ priser: v.priser, pris_ean: v.pris_ean }).eq('id', v.id),
        v.produkt_id && !v.produkt?.ean && v.pris_ean ? supabase.from('produkt').update({ kassal_ean: v.pris_ean }).eq('id', v.produkt_id) : null,
      ])));
      const rangering = sammenlign(nye, kjeder, husstand, handledato, minne);
      const funnet = nye.filter((v) => v.priser && Object.keys(v.priser).length).length;
      await lagrePrisvalg({ tid: new Date().toISOString(), valgt: rangering[0]?.kjede || null, funnet, av: nye.length });
      vis(rangering[0] ? `Billigst: ${butikkNavn(rangering[0].kjede)}` : 'Fant ingen priser');
    } catch (e) {
      vis(`Kunne ikke hente priser: ${e.message}`);
    }
    setHenterPriser(false);
  }

  const kurvFor = (id) => kurv.find((k) => k.handleliste_id === id);
  const ekstra = kurv.filter((k) => !k.handleliste_id);

  async function kryss(v) {
    await oppdater(v.id, { avkrysset: !v.avkrysset, avkrysset_tid: v.avkrysset ? null : new Date().toISOString() });
    // Tas varen ut av kurven, forsvinner også bildet av den.
    const k = v.avkrysset && kurvFor(v.id);
    if (k) { await fjernFraKurv(k).catch(() => {}); setKurv((ks) => ks.filter((x) => x.id !== k.id)); }
  }

  // Bilde i handlevogna: varen krysses av og legges i kurven med navn, størrelse og dato.
  async function foto(v, fil) {
    const nøkkel = v ? v.id : 'ekstra';
    setLaster((l) => ({ ...l, [nøkkel]: true }));
    try {
      const k = await fotograferTilKurv(fil, husstand, v);
      if (v && !v.avkrysset) await oppdater(v.id, { avkrysset: true, avkrysset_tid: new Date().toISOString() });
      setKurv((ks) => [...ks.filter((x) => !(v && x.handleliste_id === v.id)), k]);
      vis(`I kurven: ${kurvTekst(k)}`);
    } catch (e) {
      vis(`Bildet kunne ikke leses: ${e.message}`);
    }
    setLaster((l) => ({ ...l, [nøkkel]: false }));
  }

  async function fjernEkstra(k) {
    try { await fjernFraKurv(k); setKurv((ks) => ks.filter((x) => x.id !== k.id)); vis(`${k.navn} tatt ut av kurven`); }
    catch (e) { vis(e.message); }
  }

  async function fjern(v) {
    setVarer((vs) => vs.filter((x) => x.id !== v.id));
    const { error } = await supabase.from('handleliste_vare').update({ status: 'fjernet' }).eq('id', v.id);
    if (error) { vis(error.message); last(); return; }
    const tekst = v.kilde === 'manuell' ? `${v.navn} fjernet` : `${v.navn} fjernet – kommer ikke tilbake før neste handledag`;
    vis(tekst, async () => { await supabase.from('handleliste_vare').update({ status: 'aktiv' }).eq('id', v.id); last(); });
  }

  async function fast(v) {
    try {
      await rpc('sett_fast', { p_vare: v.id, p_fast: v.kilde !== 'fast' });
      vis(v.kilde === 'fast' ? `${v.navn} er ikke lenger fast` : `${v.navn} kommer nå på listen hver torsdag`);
      last();
    } catch (e) { vis(e.message); }
  }

  // «Har vi dette?» – sjekk lageret før varen legges til.
  function påLeggTil(e) {
    e.preventDefault();
    const navn = ny.trim();
    if (!navn) return;
    if (harVi) { leggTil(navn); return; }
    // Under 15 % igjen regnes som brukt opp, og gir ikke «dere har allerede».
    const iLagret = muligeILager(navn, grupper(lager).filter((p) => Number(p.andel) >= 0.15 || (p.antall || 1) > 1));
    // Samme eller lignende vare som allerede står på listen (ikke krysset av).
    const påListen = varer.filter((v) => !v.avkrysset && erLike(v.navn, navn));
    if (iLagret.length || påListen.length) {
      setHarVi({ lager: iLagret, liste: påListen, antall: Object.fromEntries(påListen.map((v) => [v.id, v.antall + nyAntall])) });
      return;
    }
    leggTil(navn);
  }

  async function leggTil(navn) {
    try {
      await rpc('legg_til_handleliste', { p_navn: navn, p_antall: nyAntall, p_avdeling: gjettAvdeling(navn) });
      setNy(''); setNyAntall(1); setHarVi(null);
      last();
    } catch (e) { vis(e.message); }
  }

  async function oppdaterForslag() {
    setOppdaterer(true);
    try { const n = await rpc('oppdater_min_handleliste'); vis(n ? `${n} varer foreslått` : 'Ingen nye forslag akkurat nå'); last(); }
    catch (e) { vis(e.message); }
    setOppdaterer(false);
  }

  if (!varer) return <p className="midt"><span className="spinn" /></p>;

  // Sunnere alternativ vises av og til, ikke på hver tur: høyst to rader, og ulike rader fra uke til uke.
  const uke = Math.floor(Date.now() / 6048e5);
  const sunnereIder = varer.filter((v) => v.produkt?.prosessering === 'ultra' && v.produkt?.sunnere_alt)
    .map((v) => v.id).sort((a, b) => ((parseInt(a.slice(0, 6), 16) + uke * 7919) % 97) - ((parseInt(b.slice(0, 6), 16) + uke * 7919) % 97)).slice(0, 2);
  const visSunnere = (id) => uke % 2 === 0 && sunnereIder.includes(id);

  const dobbelte = finnDobbelte(varer).length;
  const flagget = varer.filter((v) => v.kontroll === 'ikke_pa_kvittering');
  const vanlige = varer.filter((v) => v.kontroll !== 'ikke_pa_kvittering');
  const igjen = vanlige.filter((v) => !v.avkrysset).length;
  const neste = nesteHandledag(husstand.handledag ?? 4, husstand.handletime ?? 14)
    .toLocaleDateString('nb-NO', { weekday: 'long', day: 'numeric', month: 'long' });
  const avdelinger = [...new Set(vanlige.map((v) => v.avdeling))].sort((a, b) => avdelingRekke(a) - avdelingRekke(b));

  const rad = (v, stor = false) => (
    <li key={v.id} className={`hrad${v.avkrysset ? ' tatt' : ''}${stor ? ' stor' : ''}`}>
      <button type="button" className="hrad-hoved" onClick={() => kryss(v)} aria-pressed={v.avkrysset}>
        <span className="sjekkboks">{v.avkrysset && <Ikon navn="sjekk" størrelse={stor ? 26 : 20} />}</span>
        <span className="hrad-tekst">
          <b>{v.navn}{v.antall > 1 && <span className="antall"> × {v.antall}</span>}</b>
          {kurvFor(v.id)
            ? <small className="kurvinfo"><Ikon navn="kamera" størrelse={13} /> {kurvTekst(kurvFor(v.id))}</small>
            : !stor && v.begrunnelse && <small>{v.begrunnelse}</small>}
          {!v.avkrysset && iLager[v.id] && <small className="harlager">Har allerede: {lagerTekst(iLager[v.id])}</small>}
          {!v.avkrysset && (() => {
            const her = valgtKjede ? prisHos(v, valgtKjede) : null;
            const annet = valgtKjede ? billigereAnnetSted(v, valgtKjede, kjeder, husstand, handledato) : null;
            const kilo = KILOVARER.has(v.avdeling) ? kiloprisFor(v, valgtKjede, minne) : null;
            const sist = fraMinne(v, minne);
            const kiloTekst = kilo ? `${kilo.kilde === 'minne' ? '≈ ' : ''}${kr(kilo.pris)} kr/kg` : null;
            return (
              <>
                {typeof her === 'number'
                  ? <small className="prisinfo">{kr(her * (v.antall || 1))} kr hos {kjedeNavn(valgtKjede)}{kiloTekst ? ` · ${kiloTekst}` : ''}</small>
                  : kiloTekst
                  ? <small className="prisinfo">{kiloTekst}{kilo.butikk ? ` (sist på ${kilo.butikk})` : ''}</small>
                  : sist?.siste_pris
                  ? <small className="prisinfo">≈ {kr(Number(sist.siste_pris) * (v.antall || 1))} kr{sist.butikk ? ` (sist på ${sist.butikk})` : ' (sist kjøpt)'}</small>
                  : null}
                {v.produkt?.prosessering === 'ultra' && v.produkt?.sunnere_alt && visSunnere(v.id)
                  && <small className="sunnere">Sunnere: {v.produkt.sunnere_alt}</small>}
                {annet && <small className="billigere">{annet.prosent} % billigere på {butikkNavn(annet.kjede)}: {kr(annet.pris)} kr</small>}
              </>
            );
          })()}
        </span>
        {!stor && <span className={`kilde kilde-${v.kilde}`}>{v.kilde === 'fast' && <Ikon navn="stjerne" størrelse={12} />}{KILDE[v.kilde]}</span>}
      </button>
      <KurvFoto stor={stor} laster={laster[v.id]} etikett={`Ta bilde av ${v.navn}`} onFil={(f) => foto(v, f)} />
      {!stor && (
        <button type="button" className="hrad-mer" aria-label={`Valg for ${v.navn}`} aria-expanded={åpen === v.id}
          onClick={() => setÅpen(åpen === v.id ? null : v.id)}><Ikon navn="prikker" størrelse={20} /></button>
      )}
      {!stor && åpen === v.id && (
        <div className="hrad-valg">
          <form className="nytt-navn" onSubmit={(e) => {
            e.preventDefault();
            const navn = new FormData(e.currentTarget).get('navn').trim();
            if (navn && navn !== v.navn) { oppdater(v.id, { navn, produkt_id: null }); vis(`Endret til «${navn}»`); }
          }}>
            <input name="navn" defaultValue={v.navn} aria-label="Navn på varen" placeholder="F.eks. Rosmarin, fersk" />
            <button type="submit">Lagre navn</button>
          </form>
          <div className="teller liten">
            <button type="button" aria-label="Færre" onClick={() => v.antall > 1 && oppdater(v.id, { antall: v.antall - 1 })}>−</button>
            <b>{v.antall}</b>
            <button type="button" aria-label="Flere" onClick={() => oppdater(v.id, { antall: v.antall + 1 })}>+</button>
          </div>
          <select value={v.avdeling} aria-label="Avdeling" onChange={(e) => oppdater(v.id, { avdeling: e.target.value })}>
            {AVDELINGER.map(([k, n]) => <option key={k} value={k}>{n}</option>)}
          </select>
          <button type="button" className={v.kilde === 'fast' ? 'på' : ''} onClick={() => fast(v)}><Ikon navn="stjerne" størrelse={18} /> {v.kilde === 'fast' ? 'Fast' : 'Gjør fast'}</button>
          <button type="button" className="kastet" onClick={() => fjern(v)}><Ikon navn="kryss" størrelse={18} /> Fjern</button>
          {v.kilde !== 'manuell' && <button type="button" onClick={async () => {
            try { await rpc('aldri_foreslaa', { p_vare: v.id }); vis(`${v.navn} foreslås ikke mer`); last(); } catch (e) { vis(e.message); }
          }}>Ikke foreslå igjen</button>}
          {iLager[v.id] && <button type="button" onClick={() => ikkeSamme(v)}>Ikke samme vare som {iLager[v.id].navn}</button>}
        </div>
      )}
    </li>
  );

  return (
    <section className="handleliste">
      {kontroll && <ListeKontroll varer={varer} vis={vis} onFerdig={() => { setKontroll(false); last(); }} />}
      <div className="handle-hode">
        <div>
          <p className="dato">Neste handel {neste} · {igjen} {igjen === 1 ? 'vare' : 'varer'}</p>
          <h1>Handleliste</h1>
        </div>
        <div className="hode-knapper">
          <button type="button" className="sekundær liten" onClick={oppdaterForslag} disabled={oppdaterer}>
            <Ikon navn="oppdater" størrelse={18} /> {oppdaterer ? 'Beregner …' : 'Oppdater forslag'}
          </button>
          <button type="button" className="sekundær liten" onClick={() => setImporterer(true)}>
            <Ikon navn="kvittering" størrelse={18} /> Lim inn liste
          </button>
          <button type="button" className="sekundær liten" onClick={() => setKontroll(true)}>
            <Ikon navn="sjekk" størrelse={18} /> Kontroller listen{dobbelte ? <span className="merke-tall">{dobbelte}</span> : null}
          </button>
        </div>
      </div>

      {!tur && varer?.length > 0 && (
        kjeder.length ? (
          <PrisKort rangering={sammenlign(varer, kjeder, husstand, handledato, minne)} valgt={valgtKjede} prisvalg={prisvalg}
            butikkNavn={butikkNavn} henter={henterPriser} onHent={sammenlignPriser} trippel={erTrippelTrumf(handledato)}
            onVelg={(k) => lagrePrisvalg({ ...(prisvalg || {}), valgt: k })} />
        ) : (
          <button type="button" className="lenke pris-oppsett" onClick={() => gåTil('mer')}>Velg butikkene dere handler i under Mer for å sammenligne priser</button>
        )
      )}

      {importerer && <ListeImport husstand={husstand} vis={vis} onLukk={() => setImporterer(false)} onFerdig={() => { setImporterer(false); last(); }} />}

      {!tur && <ForbruksSjekk husstand={husstand} vis={vis} onLagtTil={last} />}

      {kurv.length > 0 && !ferdig && (
        <div className="banner rolig">
          <Ikon navn="kurv" størrelse={22} />
          <span><b>{kurv.length} {kurv.length === 1 ? 'vare' : 'varer'} i kurven</b> venter på kvitteringen.</span>
          <button type="button" className="primær" onClick={() => gåTil('inn', 'kvittering')}>Kvittering</button>
        </div>
      )}

      {ferdig && (
        <div className="banner rolig">
          <Ikon navn="kvittering" størrelse={22} />
          <span><b>Handleturen er ferdig.</b> Registrer kvitteringen, så avstemmes listen mot det dere faktisk kjøpte.</span>
          <button type="button" className="primær" onClick={() => gåTil('inn', 'kvittering')}>Kvittering</button>
        </div>
      )}

      {flagget.length > 0 && (
        <div className="kort flagget">
          <h3>Krysset av, men ikke funnet på kvitteringen</h3>
          <ul className="flagliste">
            {flagget.map((v) => (
              <li key={v.id}>
                <span><b>{v.navn}</b>{v.antall > 1 && <span className="antall"> × {v.antall}</span>}</span>
                <span className="valg">
                  <button type="button" onClick={() => oppdater(v.id, { status: 'kjopt', kontroll: null })}>Kjøpt likevel</button>
                  <button type="button" onClick={() => oppdater(v.id, { avkrysset: false, avkrysset_tid: null, kontroll: null })}>Ikke kjøpt</button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <form className="legg-til" onSubmit={påLeggTil}>
        <input value={ny} onChange={(e) => { setNy(e.target.value); setHarVi(null); }} placeholder="Legg til vare …" aria-label="Ny vare" enterKeyHint="done" />
        <div className="teller liten">
          <button type="button" aria-label="Færre" onClick={() => setNyAntall(Math.max(1, nyAntall - 1))}>−</button>
          <b>{nyAntall}</b>
          <button type="button" aria-label="Flere" onClick={() => setNyAntall(nyAntall + 1)}>+</button>
        </div>
        <button type="submit" className="primær" aria-label="Legg til"><Ikon navn="inn" størrelse={22} /></button>
      </form>
      {harVi && (() => {
        const navn = ny.trim();
        const sammeNavn = harVi.liste.some((v) => v.navn.toLowerCase() === navn.toLowerCase());
        const ferdig = () => { setHarVi(null); setNy(''); setNyAntall(1); };
        return (
          <div className="harvi dobbel">
            <b>«{navn}»</b>
            {harVi.liste.length > 0 && (
              <div>
                <small>Står allerede på listen</small>
                <ul>
                  {harVi.liste.map((v) => (
                    <li key={v.id}>
                      <span>{v.navn} × {v.antall}</span>
                      <span className="valg">
                        <span className="teller liten">
                          <button type="button" aria-label="Færre" disabled={harVi.antall[v.id] <= 1}
                            onClick={() => setHarVi({ ...harVi, antall: { ...harVi.antall, [v.id]: harVi.antall[v.id] - 1 } })}>−</button>
                          <b>{harVi.antall[v.id]}</b>
                          <button type="button" aria-label="Flere"
                            onClick={() => setHarVi({ ...harVi, antall: { ...harVi.antall, [v.id]: harVi.antall[v.id] + 1 } })}>+</button>
                        </span>
                        <button type="button" className="primær" onClick={async () => {
                          await oppdater(v.id, { antall: harVi.antall[v.id] }); vis(`${v.navn}: ${harVi.antall[v.id]} på listen`); ferdig();
                        }}>Sett antall</button>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {harVi.lager.length > 0 && (
              <div>
                <small>Hjemme</small>
                <ul>{[...new Map(harVi.lager.map((p) => [p.produkt_id, p])).values()].slice(0, 4)
                  .map((p) => <li key={p.produkt_id}>{p.navn} – {beholdningTekst(lager, p.produkt_id)}</li>)}</ul>
              </div>
            )}
            <span className="valg">
              {!sammeNavn && <button type="button" onClick={() => leggTil(navn)}>{harVi.liste.length ? 'Legg til som ny rad' : `Legg til ${nyAntall > 1 ? `${nyAntall} ` : ''}likevel`}</button>}
              <button type="button" className="lenke" onClick={ferdig}>Avbryt</button>
            </span>
          </div>
        );
      })()}

      <label className={`impulsknapp${laster.ekstra ? ' laster' : ''}`}>
        <input type="file" accept="image/*" capture="environment" disabled={laster.ekstra}
          onChange={(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) foto(null, f); }} />
        <span className="impuls-ikon">{laster.ekstra ? <span className="spinn" /> : <Ikon navn="kamera" størrelse={24} />}</span>
        <span><b>Impulskjøp</b><small>Ta bilde av en vare som ikke står på listen</small></span>
      </label>

      {vanlige.length > 0 && (
        <button type="button" className="kamera tur-knapp" onClick={() => { setTur(true); setÅpen(null); }}>
          <span className="knapp-ikon"><Ikon navn="kurv" størrelse={30} /></span>
          <span className="knapp-tekst"><span>Start handletur</span><small>Store linjer, skjermen holdes på</small></span>
        </button>
      )}

      {avdelinger.map((a) => (
        <div key={a} className="avdeling">
          <h3>{avdelingNavn(a)}</h3>
          <ul className="hliste">{vanlige.filter((v) => v.avdeling === a).map((v) => rad(v))}</ul>
        </div>
      ))}
      {ekstra.length > 0 && (
        <div className="avdeling">
          <h3>Impulskjøp i kurven</h3>
          <ul className="hliste">{ekstra.map((k) => <EkstraRad key={k.id} k={k} onFjern={fjernEkstra} />)}</ul>
        </div>
      )}
      {!varer.length && <p className="tomt">Listen er tom. Forslag kommer torsdag kl. 14, eller trykk «Oppdater forslag».</p>}

      {tur && <Handletur varer={vanlige} rad={rad} ekstra={ekstra} onFjernEkstra={fjernEkstra}
        laster={laster.ekstra} onImpuls={(f) => foto(null, f)} onFerdig={() => { setTur(false); setFerdig(true); last(); }} onLukk={() => setTur(false)} />}
    </section>
  );
}

// Fullskjerm i butikken: store linjer, avkryssede nederst, skjermen holdes på.
function PrisKort({ rangering, valgt, prisvalg, butikkNavn, henter, onHent, onVelg, trippel }) {
  const harPriser = prisvalg?.tid && rangering.some((r) => r.sum > 0);
  const billigst = rangering[0];
  return (
    <div className="kort priskort">
      <div className="priskort-hode">
        <span><b>Hvor er det billigst?</b>
          <small className="dempet">{harPriser
            ? `${prisvalg.funnet ?? '?'} av ${prisvalg.av ?? '?'} varer funnet · ${new Date(prisvalg.tid).toLocaleString('nb-NO', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}`
            : 'Priser fra Kassalapp for butikkene deres'}</small></span>
        <button type="button" className="sekundær liten" disabled={henter} onClick={onHent}>
          {henter ? <><span className="spinn" /> Henter …</> : harPriser ? 'Oppdater' : 'Sammenlign priser'}
        </button>
      </div>
      {trippel && <p className="trippel">Trippel-Trumf på handledagen: 3 % Trumf-bonus</p>}
      {harPriser && (
        <ul className="kjedeliste">
          {rangering.map((r) => (
            <li key={r.kjede}>
              <button type="button" className={r.kjede === valgt ? 'på' : ''} onClick={() => onVelg(r.kjede)}>
                <span><b>{butikkNavn(r.kjede)}</b>{r.kjede === billigst.kjede && r.dekning >= 0.6 && <em>Billigst</em>}
                  <small className="dempet">{r.bonus ? `etter ${String(r.bonus).replace('.', ',')} % bonus · ` : ''}{Math.round(r.dekning * 100)} % av varene har pris{r.anslått ? `, ${r.anslått} anslått` : ''}{r.fraMinne ? `, ${kr(r.fraMinne)} kr fra sist dere kjøpte` : ''}</small></span>
                <span className="beløp"><b>{kr(r.netto)} kr</b>{r.kjede !== billigst.kjede && <small>+{kr(r.netto - billigst.netto)}</small>}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {harPriser && <p className="dempet liten-tekst">Trykk på en butikk for å handle der. Varer som er minst 20 % billigere et annet sted, merkes i listen.</p>}
    </div>
  );
}

function EkstraRad({ k, onFjern, stor }) {
  return (
    <li className={`hrad tatt ekstra${stor ? ' stor' : ''}`}>
      <div className="hrad-hoved">
        <span className="sjekkboks"><Ikon navn="kamera" størrelse={stor ? 22 : 18} /></span>
        <span className="hrad-tekst"><b>{k.navn}{k.antall > 1 && <span className="antall"> × {k.antall}</span>}</b><small className="kurvinfo">{kurvTekst(k)}</small></span>
      </div>
      <button type="button" className="hrad-mer" aria-label={`Ta ${k.navn} ut av kurven`} onClick={() => onFjern(k)}><Ikon navn="kryss" størrelse={20} /></button>
    </li>
  );
}

function Handletur({ varer, rad, ekstra, onFjernEkstra, laster, onImpuls, onFerdig, onLukk }) {
  const lås = useRef(null);
  useEffect(() => {
    (async () => { try { lås.current = await navigator.wakeLock?.request('screen'); } catch { /* ikke støttet */ } })();
    const gjenoppta = async () => { if (document.visibilityState === 'visible' && lås.current?.released) { try { lås.current = await navigator.wakeLock.request('screen'); } catch { /* */ } } };
    document.addEventListener('visibilitychange', gjenoppta);
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('visibilitychange', gjenoppta); lås.current?.release?.(); document.body.style.overflow = ''; };
  }, []);

  const igjen = varer.filter((v) => !v.avkrysset);
  const tatt = varer.filter((v) => v.avkrysset);
  const avdelinger = [...new Set(igjen.map((v) => v.avdeling))].sort((a, b) => avdelingRekke(a) - avdelingRekke(b));

  return (
    <div className="handletur" role="dialog" aria-label="Handletur">
      <header>
        <button type="button" className="lenke" onClick={onLukk}>Lukk</button>
        <div className="fremdrift"><b>{tatt.length} av {varer.length} i kurven</b><div className="spor"><span style={{ width: `${varer.length ? (tatt.length / varer.length) * 100 : 0}%` }} /></div></div>
        <button type="button" className="primær" onClick={onFerdig}>Ferdig</button>
      </header>
      {/* Impulskjøp: alltid synlig nede i hjørnet under handleturen. */}
      <label className={`impuls-flytende${laster ? ' laster' : ''}`} aria-label="Impulskjøp – ta bilde av vare som ikke står på listen">
        <input type="file" accept="image/*" capture="environment" disabled={laster}
          onChange={(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) onImpuls(f); }} />
        {laster ? <span className="spinn" /> : <Ikon navn="kamera" størrelse={26} />}
        <span>Impulskjøp</span>
      </label>
      <div className="tur-innhold">
        {avdelinger.map((a) => (
          <div key={a} className="avdeling">
            <h3>{avdelingNavn(a)}</h3>
            <ul className="hliste">{igjen.filter((v) => v.avdeling === a).map((v) => rad(v, true))}</ul>
          </div>
        ))}
        {!igjen.length && <p className="tomt midt-tekst">Alt er i kurven. Trykk «Ferdig» og registrer kvitteringen hjemme.</p>}
        {(tatt.length > 0 || ekstra.length > 0) && (
          <div className="avdeling i-kurven">
            <h3>I kurven ({tatt.length + ekstra.length})</h3>
            <ul className="hliste">
              {tatt.map((v) => rad(v, true))}
              {ekstra.map((k) => <EkstraRad key={k.id} k={k} stor onFjern={onFjernEkstra} />)}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
