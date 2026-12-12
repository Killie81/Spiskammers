import { useEffect, useState } from 'react';
import { supabase, rpc, spørClaude } from '../supabase.js';
import { gjettAvdeling } from '../format.js';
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

// Neste handledag og uka etter: [{ dato, ukedag }] fra i morgen og frem.
function nesteUke(handledag = 4) {
  const d = new Date(); d.setDate(d.getDate() + 1);
  while ((d.getDay() || 7) !== handledag) d.setDate(d.getDate() + 1);
  return Array.from({ length: 7 }, (_, i) => {
    const x = new Date(d); x.setDate(d.getDate() + i);
    return { dato: x.toLocaleDateString('sv-SE'), ukedag: x.getDay() || 7 };
  });
}

// Middagshjelp: familien velger hvilke dager de vil ha forslag til og hvor mange som spiser.
// Claude lager bare de dagene, så det blir billigere og ingen meny lages uten at noen trenger den.
function Planlegger({ husstand, onLag, onAvbryt, lager2 }) {
  const uke = nesteUke(husstand.handledag ?? 4);
  const std = (d) => Number(husstand.middag_antall?.[String(d)] ?? (d >= 4 ? 4 : 3));
  const [valg, setValg] = useState(() => Object.fromEntries(uke.map((u) => [u.dato, { med: false, antall: std(u.ukedag) }])));
  const [ønske, setØnske] = useState('');
  const valgte = uke.filter((u) => valg[u.dato].med);
  const sett = (dato, felt) => setValg((v) => ({ ...v, [dato]: { ...v[dato], ...felt } }));
  return (
    <div className="kort ukesmeny">
      <h2>Middagshjelp neste uke</h2>
      <p className="dempet">Velg dagene dere vil ha forslag til, og hvor mange som spiser. Claude bruker det dere har hjemme, fryseren først.</p>
      <ul className="planlegger">
        {uke.map((u) => (
          <li key={u.dato} className={valg[u.dato].med ? 'på' : ''}>
            <label>
              <input type="checkbox" checked={valg[u.dato].med} onChange={() => sett(u.dato, { med: !valg[u.dato].med })} />
              <span>{new Date(`${u.dato}T12:00:00`).toLocaleDateString('nb-NO', { weekday: 'long', day: 'numeric', month: 'short' })}
                {u.ukedag === 4 && <small> · ferdigmat</small>}{u.ukedag === 7 && <small> · prepdag</small>}</span>
            </label>
            {valg[u.dato].med && (
              <div className="teller liten">
                <button type="button" aria-label="Færre" disabled={valg[u.dato].antall <= 1} onClick={() => sett(u.dato, { antall: valg[u.dato].antall - 1 })}>−</button>
                <b><Ikon navn="person" størrelse={14} />{valg[u.dato].antall}</b>
                <button type="button" aria-label="Flere" onClick={() => sett(u.dato, { antall: valg[u.dato].antall + 1 })}>+</button>
              </div>
            )}
          </li>
        ))}
      </ul>
      <label>Ønsker (valgfritt)
        <input value={ønske} onChange={(e) => setØnske(e.target.value)} placeholder="F.eks. fisk på fredag, noe raskt mandag" />
      </label>
      <div className="valg">
        <button type="button" className="primær" disabled={!valgte.length || lager2}
          onClick={() => onLag(valgte.map((u) => ({ dato: u.dato, antall: valg[u.dato].antall })), ønske.trim())}>
          {lager2 ? <><span className="spinn" /> Lager forslag …</> : `Lag forslag${valgte.length ? ` (${valgte.length} ${valgte.length === 1 ? 'dag' : 'dager'})` : ''}`}
        </button>
        {onAvbryt && <button type="button" className="lenke" onClick={onAvbryt}>Avbryt</button>}
      </div>
    </div>
  );
}

// Ukesmeny for dagene familien ba om hjelp til.
export default function Ukesmeny({ husstand, vis, onVis, gåTil }) {
  const [planlegg, setPlanlegg] = useState(false);
  const [meny, setMeny] = useState(undefined);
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
      const r = await spørClaude({ modus: 'dag_oppskrift', dag: { dato: d.dato, antall: d.antall, type: d.type, rett: d.rett, hvorfor: d.hvorfor } });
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

  async function lagNy(dager, ønske) {
    setLager2(true);
    try { setMeny(await spørClaude({ modus: 'ukesmeny', dager, ønske })); setPlanlegg(false); }
    catch (e) { vis(`Fikk ikke laget forslag: ${e.message}`); }
    setLager2(false);
  }

  async function bytt(n) {
    const d = meny.dager[n];
    setBytter(n);
    try {
      const ny = await spørClaude({
        modus: 'bytt_dag', dag: { dato: d.dato, antall: d.antall, type: d.type },
        unngå: meny.dager.map((x) => x.rett).filter(Boolean),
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

  // Ingen meny for kommende uke (eller familien vil lage ny): vis planleggeren.
  const nesteFra = nesteUke(husstand.handledag ?? 4)[0].dato;
  if (!meny || planlegg || (meny.fra < nesteFra && meny.dager.every((d) => d.dato < idagIso()))) {
    return <Planlegger husstand={husstand} lager2={lager2} onLag={lagNy} onAvbryt={meny && planlegg ? () => setPlanlegg(false) : null} />;
  }

  const fisk = meny.dager.filter((d) => d.fisk).length;
  const idag = idagIso();
  return (
    <div className="kort ukesmeny">
      <div className="ukesmeny-hode">
        <h2>Middagsplan</h2>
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
        <button type="button" className="lenke" onClick={() => setPlanlegg(true)}>Ny plan</button>
      </div>
    </div>
  );
}
