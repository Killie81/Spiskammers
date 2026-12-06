import { useEffect, useMemo, useState } from 'react';
import { supabase, rpc, spørClaude } from '../supabase.js';
import { grupper, gjettAvdeling } from '../format.js';
import { fraClaude } from '../oppskrift.js';
import Ikon from './Ikon.jsx';

const KORT_DAG = ['', 'man', 'tir', 'ons', 'tor', 'fre', 'lør', 'søn'];
const ukedag = (iso) => { const d = new Date(`${iso}T12:00:00`).getDay(); return d === 0 ? 7 : d; };
const datoTekst = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('nb-NO', { weekday: 'long', day: 'numeric', month: 'short' });
const idagIso = () => new Date().toLocaleDateString('sv-SE');
const tekst = (m) => (typeof m === 'string' ? m : m?.navn || '');

// Dagens rett som oppskrift, skalert til antall personer den dagen.
export function dagSomOppskrift(d) {
  const o = fraClaude({ ...d, navn: d.rett });
  const fra = Number(d.porsjoner) || d.antall || 4;
  const til = d.antall || fra;
  const f = til / fra;
  return {
    ...o, porsjoner: til, hvorfor: d.hvorfor,
    ingredienser: o.ingredienser.map((i) => ({ ...i, mengde: i.mengde != null && f !== 1 ? Math.round(i.mengde * f * 10) / 10 : i.mengde })),
  };
}

// Ukesmeny torsdag–onsdag. Lages automatisk onsdag ettermiddag, eller her med et trykk.
export default function Ukesmeny({ lager, vis, onVis, gåTil }) {
  const [meny, setMeny] = useState(undefined);
  const lagerTekst = useMemo(() => grupper(lager).filter((p) => p.sted !== 'husholdning')
    .map((p) => ({ navn: p.navn, kategori: p.kategori, sted: p.sted, andel: Number(p.andel), holdbarhet: p.holdbarhet })), [lager]);
  const [lager2, setLager2] = useState(false); // lager ny meny
  const [bytter, setBytter] = useState(null);
  const [legger, setLegger] = useState(false);
  const [henter, setHenter] = useState(null); // dag som får oppskrift

  // Full oppskrift hentes første gang dagen åpnes, og lagres i menyen.
  async function seOppskrift(n) {
    const d = meny.dager[n];
    if ((d.ingredienser || []).length) { onVis(dagSomOppskrift(d)); return; }
    setHenter(n);
    try {
      const r = await spørClaude({ modus: 'dag_oppskrift', dag: { dato: d.dato, antall: d.antall, type: d.type, rett: d.rett, hvorfor: d.hvorfor }, lager: lagerTekst });
      const ny = { ...d, ingredienser: r.ingredienser || [], fremgangsmate: r.fremgangsmate || [], porsjoner: r.porsjoner || d.antall, tid_min: r.tid_min || d.tid_min };
      await lagre({ dager: meny.dager.map((x, k) => (k === n ? ny : x)) });
      onVis(dagSomOppskrift(ny));
    } catch (e) { vis(`Fikk ikke hentet oppskriften: ${e.message}`); }
    setHenter(null);
  }

  useEffect(() => {
    // Gjeldende eller kommende meny: den siste som ikke er helt utløpt.
    supabase.from('ukesmeny').select('*').gte('fra', new Date(Date.now() - 6 * 864e5).toLocaleDateString('sv-SE'))
      .order('fra', { ascending: false }).limit(1)
      .then(({ data }) => setMeny(data?.[0] || null), () => setMeny(null));
  }, []);

  async function lagre(endring) {
    const { data, error } = await supabase.from('ukesmeny').update(endring).eq('id', meny.id).select().single();
    if (error) { vis(error.message); return; }
    setMeny(data);
  }

  async function lagNy() {
    setLager2(true);
    try { setMeny(await spørClaude({ modus: 'ukesmeny' })); }
    catch (e) { vis(`Fikk ikke laget ukesmeny: ${e.message}`); }
    setLager2(false);
  }

  async function bytt(n) {
    const d = meny.dager[n];
    setBytter(n);
    try {
      const ny = await spørClaude({
        modus: 'bytt_dag', dag: { dato: d.dato, antall: d.antall, type: d.type },
        unngå: meny.dager.map((x) => x.rett).filter(Boolean), lager: lagerTekst,
      });
      await lagre({ dager: meny.dager.map((x, k) => (k === n ? { ...x, ingredienser: [], fremgangsmate: [], porsjoner: d.antall, ...ny, dato: d.dato, type: d.type, antall: d.antall } : x)) });
    } catch (e) { vis(`Fikk ikke byttet: ${e.message}`); }
    setBytter(null);
  }

  const settAntall = (n, antall) => lagre({ dager: meny.dager.map((x, k) => (k === n ? { ...x, antall: Math.max(0, antall) } : x)) });

  async function godkjenn() {
    setLegger(true);
    try {
      // Samme vare til flere dager blir én rad med notat om hvilke dager.
      const samlet = new Map();
      for (const d of meny.dager) {
        if (!d.antall) continue;
        for (const m of d.mangler || []) {
          // «600 g torskefilet» → vare «Torskefilet», mengden i notatet.
          const r = tekst(m).trim().match(/^(\d+(?:[.,]\d+)?\s*(?:g|kg|ml|dl|l|stk|pk|boks|bokser|fedd|pakker?)?\.?)\s+(.+)$/i);
          const navn = (r ? r[2] : tekst(m)).trim();
          if (!navn) continue;
          const k = navn.toLowerCase();
          const x = samlet.get(k) || { navn: navn.charAt(0).toUpperCase() + navn.slice(1), dager: [] };
          x.dager.push(`${KORT_DAG[ukedag(d.dato)]}${r ? ` ${r[1]}` : ''}`);
          samlet.set(k, x);
        }
      }
      const varer = [...samlet.values()].map((x) => ({ navn: x.navn, antall: 1, avdeling: gjettAvdeling(x.navn), notat: `Ukesmeny: ${x.dager.join(', ')}` }));
      const n = varer.length ? await rpc('legg_til_mange', { p_varer: varer }) : 0;
      await lagre({ status: 'godkjent' });
      vis(n ? `${n} varer lagt på handlelisten` : 'Ukesmenyen er godkjent – dere har alt');
    } catch (e) { vis(`Kunne ikke legge på listen: ${e.message}`); }
    setLegger(false);
  }

  if (meny === undefined) return null;

  if (!meny) {
    return (
      <div className="kort ukesmeny">
        <h2>Ukesmeny</h2>
        <p className="dempet">Middager fra handledagen og en uke frem: sunt, fisk minst to ganger, mest mulig fra bunnen og fra det dere har hjemme. Lages automatisk dagen før handledagen.</p>
        <button type="button" className="primær stor" disabled={lager2} onClick={lagNy}>
          {lager2 ? <><span className="spinn" /> Planlegger uka …</> : 'Lag ukesmeny nå'}
        </button>
      </div>
    );
  }

  const fisk = meny.dager.filter((d) => d.fisk).length;
  const idag = idagIso();
  return (
    <div className="kort ukesmeny">
      <div className="ukesmeny-hode">
        <h2>Ukesmeny</h2>
        <span className={`merkelapp${meny.status === 'godkjent' ? ' ok' : ''}`}>{meny.status === 'godkjent' ? 'Godkjent' : 'Forslag'}</span>
      </div>
      <p className="dempet">{fisk} fiskemiddager · {meny.dager.reduce((a, d) => a + (d.antall || 0), 0)} porsjoner i alt</p>
      <ol className="menydager">
        {meny.dager.map((d, n) => (
          <li key={d.dato} className={`${d.type}${d.dato === idag ? ' idag' : ''}${d.antall ? '' : ' borte'}`}>
            <div className="menydag-topp">
              <span className="menydag-dato">{datoTekst(d.dato)}{d.type === 'sondag' && <small> · prepdag</small>}{d.type === 'ferdig' && <small> · ingen matlaging</small>}</span>
              <div className="teller liten" aria-label="Antall til middag">
                <button type="button" aria-label="Færre" disabled={!d.antall} onClick={() => settAntall(n, d.antall - 1)}>−</button>
                <b><Ikon navn="person" størrelse={14} />{d.antall}</b>
                <button type="button" aria-label="Flere" onClick={() => settAntall(n, d.antall + 1)}>+</button>
              </div>
            </div>
            {d.antall ? (
              <>
                <b className="rett">{d.rett || '–'}{d.fisk && <span className="fisk">Fisk</span>}</b>
                {d.hvorfor && <small className="dempet">{d.hvorfor}</small>}
                <div className="valg">
                  {d.rett && <button type="button" disabled={henter != null} onClick={() => seOppskrift(n)}>
                    {henter === n ? <><span className="spinn liten" /> Henter …</> : 'Se oppskrift'}</button>}
                  <button type="button" className="lenke" disabled={bytter != null} onClick={() => bytt(n)}>
                    {bytter === n ? <><span className="spinn liten" /> Bytter …</> : <><Ikon navn="oppdater" størrelse={15} /> Bytt</>}
                  </button>
                </div>
              </>
            ) : <small className="dempet">Ingen hjemme til middag</small>}
          </li>
        ))}
      </ol>
      {(meny.prep || []).length > 0 && (
        <div className="prep">
          <h3>Søndagsprep</h3>
          <ul>{meny.prep.map((p, n) => <li key={n}>{p.oppgave}{p.til && <small className="dempet"> · til {p.til}</small>}</li>)}</ul>
        </div>
      )}
      <div className="valg">
        {meny.status !== 'godkjent'
          ? <button type="button" className="primær" disabled={legger} onClick={godkjenn}>{legger ? 'Legger på …' : 'Godkjenn og legg det som mangler på listen'}</button>
          : <button type="button" onClick={() => gåTil('handle')}>Til handlelisten</button>}
        <button type="button" className="lenke" disabled={lager2} onClick={lagNy}>{lager2 ? 'Lager ny …' : 'Lag ny meny'}</button>
      </div>
    </div>
  );
}
