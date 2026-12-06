import { useEffect, useState } from 'react';
import { supabase, rpc, spørClaude } from '../supabase.js';
import { kjedeNavn } from '../priser.js';
import { kr, leggTilDager, ukeStart } from '../format.js';
import Ikon from '../deler/Ikon.jsx';
import { Varsler, MiddagAntall, Sunnhet } from '../deler/MerOnsdag.jsx';

export default function Mer({ husstand, setHusstand, vis }) {
  const [glass, setGlass] = useState(husstand.glass_ml);
  const [tall, setTall] = useState(null);

  useEffect(() => {
    (async () => {
      const fra = leggTilDager(null, -365);
      const fra30 = new Date(Date.now() - 30 * 864e5).toISOString();
      const [{ data: utg }, { data: svinn }, { data: impuls }] = await Promise.all([
        supabase.from('utgift').select('type, belop').gte('dato', fra),
        supabase.from('hendelse').select('id').eq('type', 'svinn').gte('tid', fra30),
        supabase.from('kurv_vare').select('pris').eq('impuls', true).eq('status', 'lagret').gte('opprettet', fra30),
      ]);
      const s = (t) => (utg || []).filter((u) => u.type === t).reduce((a, u) => a + Number(u.belop), 0);
      setTall({
        poser: s('pose'), pant: s('pant'), svinn: (svinn || []).length,
        impuls: (impuls || []).length, impulsKr: (impuls || []).reduce((a, r) => a + Number(r.pris || 0), 0),
      });
    })().catch(() => setTall({ poser: 0, pant: 0, svinn: 0, impuls: 0, impulsKr: 0 }));
  }, []);

  // Familien: hvem kan åpne søtsaker, og hvem har åpnet hva siste 30 dager.
  const [nyPerson, setNyPerson] = useState('');
  const [søtsaker, setSøtsaker] = useState({});
  useEffect(() => {
    supabase.from('pakning').select('apnet_av').not('apnet_av', 'is', null).gte('apnet', leggTilDager(null, -30))
      .then(({ data }) => setSøtsaker((data || []).reduce((m, r) => ({ ...m, [r.apnet_av]: (m[r.apnet_av] || 0) + 1 }), {})));
  }, []);
  async function lagrePersoner(personer) {
    const { data, error } = await supabase.from('husstand').update({ personer }).eq('id', husstand.id).select().single();
    if (error) return vis(error.message);
    setHusstand(data);
  }

  // Butikker og bonus: hvilke butikker i 9300/9303 dere bruker, og hva dere får tilbake.
  const [funnetButikker, setFunnetButikker] = useState(null);
  const [henterButikker, setHenterButikker] = useState(false);
  const [bonus, setBonus] = useState({ trumf: String(husstand.trumf_prosent ?? 1), coop: String(husstand.coop_prosent ?? 5) });
  async function finnButikker() {
    setHenterButikker(true);
    try {
      // Finnsnes sentrum; 15 km rekker over begge postnumrene.
      const r = await spørClaude({ modus: 'butikker', lat: 69.2297, lng: 17.9806, km: 15 });
      // Kassalapp kan ha samme butikk flere ganger; behold én per navn og adresse.
      const sett = new Set();
      const alle = (r.butikker || []).filter((b) => { const n = `${b.navn}|${b.adresse}`.toLowerCase(); if (sett.has(n)) return false; sett.add(n); return true; });
      const lokale = alle.filter((b) => b.postnr === '9300' || b.postnr === '9303');
      setFunnetButikker(lokale.length ? lokale : alle);
      if (!lokale.length) vis('Fant ingen butikker merket 9300/9303 – viser alle innen 15 km');
    } catch (e) { vis(`Kunne ikke hente butikker: ${e.message}`); }
    setHenterButikker(false);
  }
  async function lagreHusstand(endring) {
    const { data, error } = await supabase.from('husstand').update(endring).eq('id', husstand.id).select().single();
    if (error) return vis(error.message);
    setHusstand(data);
  }
  const valgtButikk = (b) => (husstand.butikker || []).some((x) => String(x.id) === String(b.id));
  const byttButikk = (b) => lagreHusstand({
    butikker: valgtButikk(b)
      ? husstand.butikker.filter((x) => String(x.id) !== String(b.id))
      : [...(husstand.butikker || []), { id: b.id, navn: b.navn, kjede: b.kjede, adresse: b.adresse }],
    prisvalg: null,
  });
  const lagreBonus = () => lagreHusstand({
    trumf_prosent: Math.max(0, Number(String(bonus.trumf).replace(',', '.')) || 0),
    coop_prosent: Math.max(0, Number(String(bonus.coop).replace(',', '.')) || 0),
  });

  // Prøvetid: start statistikken på nytt.
  const [bekreftNullstill, setBekreftNullstill] = useState(false);
  async function nullstill() {
    try {
      const n = await rpc('nullstill_statistikk');
      vis(`Statistikken starter på nytt fra i dag (${n} uttak regnes som prøving)`);
      setTall((t) => ({ ...t, svinn: 0 }));
    } catch (e) { vis(e.message); }
    setBekreftNullstill(false);
  }

  // Unormale uker (ferie, høytid) holdes utenfor når handlelisten beregner forbruket.
  const uker = [0, 1, 2, 3].map((n) => ukeStart(new Date(Date.now() - n * 7 * 864e5)));
  const [unormale, setUnormale] = useState([]);
  useEffect(() => {
    supabase.from('unormal_uke').select('uke').gte('uke', uker.at(-1)).then(({ data }) => setUnormale((data || []).map((r) => r.uke)));
  }, []);
  async function veksleUke(uke) {
    const på = unormale.includes(uke);
    setUnormale((u) => (på ? u.filter((x) => x !== uke) : [...u, uke]));
    const { error } = på
      ? await supabase.from('unormal_uke').delete().eq('uke', uke).eq('husstand_id', husstand.id)
      : await supabase.from('unormal_uke').insert({ husstand_id: husstand.id, uke });
    if (error) vis(error.message);
  }
  const ukeNavn = (u, i) => i === 0 ? 'Denne uka' : i === 1 ? 'Forrige uke' : `Uke fra ${new Date(u).toLocaleDateString('nb-NO', { day: 'numeric', month: 'short' })}`;

  // Standardbeholdere (krydderglass o.l.) med fast tomvekt.
  const [beholdere, setBeholdere] = useState([]);
  const [ny, setNy] = useState({ navn: '', vekt: '' });
  const lastBeholdere = () => supabase.from('beholder').select('id, navn, vekt_g').order('navn').then(({ data }) => setBeholdere(data || []));
  useEffect(() => { lastBeholdere(); }, []);
  async function lagreBeholder(navn, vekt) {
    if (!navn.trim() || !(Number(vekt) > 0)) { vis('Beholderen trenger navn og vekt'); return; }
    const { error } = await supabase.rpc('lagre_beholder', { p_navn: navn.trim(), p_vekt_g: Number(vekt) });
    if (error) { vis(error.message); return; }
    setNy({ navn: '', vekt: '' }); lastBeholdere(); vis(`${navn.trim()} lagret`);
  }
  async function slettBeholder(b) {
    const { error } = await supabase.from('beholder').delete().eq('id', b.id);
    if (error) { vis(error.message); return; }
    lastBeholdere(); vis(`${b.navn} slettet`);
  }

  async function lagreGlass() {
    const ml = parseInt(glass, 10);
    if (!(ml > 0)) { vis('Glasset må være over 0 ml'); return; }
    const { data, error } = await supabase.from('husstand').update({ glass_ml: ml }).eq('id', husstand.id).select().single();
    if (error) { vis(error.message); return; }
    setHusstand(data); vis(`Ett glass er nå ${ml} ml`);
  }

  return (
    <section className="mer">
      <div className="tall">
        <div className="tallkort"><Ikon navn="pose" /><b>{tall ? `${kr(tall.poser)} kr` : '…'}</b><span className="dempet">brukt på bæreposer siste år</span></div>
        <div className="tallkort"><Ikon navn="angre" /><b>{tall ? `${kr(tall.pant)} kr` : '…'}</b><span className="dempet">betalt i pant siste år</span></div>
        <div className="tallkort"><Ikon navn="søppel" /><b>{tall ? tall.svinn : '…'}</b><span className="dempet">pakninger kastet siste 30 dager</span></div>
        <div className="tallkort"><Ikon navn="kamera" /><b>{tall ? `${kr(tall.impulsKr)} kr` : '…'}</b><span className="dempet">{tall ? `${tall.impuls} impulskjøp` : 'impulskjøp'} siste 30 dager</span></div>
      </div>
      <Sunnhet />
      <Varsler husstand={husstand} vis={vis} />
      <MiddagAntall husstand={husstand} setHusstand={setHusstand} vis={vis} />
      <div className="kort skjema">
        <h2>Innstillinger</h2>
        <label>Ett glass (ml)
          <div className="glassrad"><input inputMode="numeric" value={glass} onChange={(e) => setGlass(e.target.value)} />
            <button type="button" className="primær" onClick={lagreGlass}>Lagre</button></div>
        </label>
        <button type="button" className="lenke" onClick={() => supabase.auth.signOut()}>Logg ut</button>
      </div>
      <div className="kort skjema">
        <h2>Standardbeholdere</h2>
        <p className="dempet">Beholdere dere bruker til mange forskjellige varer, som krydderglass eller oppbevaringsbokser. Vekten av den tomme beholderen trekkes fra når varen veies.</p>
        <ul className="beholderliste">
          {beholdere.map((b) => (
            <li key={b.id}>
              <span><b>{b.navn}</b></span>
              <span className="dempet">{Math.round(b.vekt_g)} g</span>
              <button type="button" className="lenke" onClick={() => slettBeholder(b)}>Slett</button>
            </li>
          ))}
          {!beholdere.length && <li className="dempet">Ingen ennå.</li>}
        </ul>
        <form className="ny-beholder" onSubmit={(e) => { e.preventDefault(); lagreBeholder(ny.navn, ny.vekt); }}>
          <input placeholder="Navn, f.eks. Krydderglass" value={ny.navn} onChange={(e) => setNy({ ...ny, navn: e.target.value })} aria-label="Navn på beholder" />
          <input placeholder="Tom vekt (g)" inputMode="decimal" value={ny.vekt} onChange={(e) => setNy({ ...ny, vekt: e.target.value.replace(',', '.') })} aria-label="Tom vekt i gram" />
          <button type="submit" className="primær">Legg til</button>
        </form>
      </div>
      <div className="kort skjema">
        <h2>Butikker og bonus</h2>
        <p className="dempet">Handlelisten sammenligner prisene i butikkene dere velger her, og foreslår den som er billigst for hele handelen.</p>
        <ul className="beholderliste">
          {(funnetButikker || husstand.butikker || []).map((b) => (
            <li key={b.id}>
              <label className="avkryss butikkvalg">
                <input type="checkbox" checked={valgtButikk(b)} onChange={() => byttButikk(b)} />
                <span>{b.navn}<small>{[kjedeNavn(b.kjede), b.adresse].filter(Boolean).join(' · ')}</small></span>
              </label>
            </li>
          ))}
          {!funnetButikker && !(husstand.butikker || []).length && <li className="dempet">Ingen butikker valgt ennå.</li>}
        </ul>
        <div className="valg">
          <button type="button" disabled={henterButikker} onClick={finnButikker}>
            {henterButikker ? 'Henter …' : funnetButikker ? 'Hent på nytt' : 'Finn butikker i 9300 og 9303'}
          </button>
        </div>
        <div className="to">
          <label>Trumf-bonus (%)<input inputMode="decimal" value={bonus.trumf} onChange={(e) => setBonus({ ...bonus, trumf: e.target.value })} onBlur={lagreBonus} /></label>
          <label>Coop kjøpeutbytte (%)<input inputMode="decimal" value={bonus.coop} onChange={(e) => setBonus({ ...bonus, coop: e.target.value })} onBlur={lagreBonus} /></label>
        </div>
        <p className="dempet liten-tekst">Trumf gjelder Kiwi, Meny, Spar og Joker (3 % på Trippel-Trumf-torsdager). Kjøpeutbyttet gjelder Extra, Prix, Obs og Coop Marked.</p>
      </div>
      <div className="kort skjema">
        <h2>Familien</h2>
        <p className="dempet">Når noen åpner en pakke med søtsaker, spør appen hvem det er.</p>
        <ul className="beholderliste">
          {(husstand.personer || []).map((n) => (
            <li key={n}>
              <span><b>{n}</b></span>
              <span className="dempet">{søtsaker[n] ? `${søtsaker[n]} søtsaker åpnet siste 30 d` : ''}</span>
              <button type="button" className="lenke" onClick={() => lagrePersoner(husstand.personer.filter((x) => x !== n))}>Fjern</button>
            </li>
          ))}
          {!(husstand.personer || []).length && <li className="dempet">Ingen lagt inn ennå.</li>}
        </ul>
        <form className="ny-beholder ny-person" onSubmit={(e) => {
          e.preventDefault();
          const n = nyPerson.trim();
          if (n && !(husstand.personer || []).includes(n)) lagrePersoner([...(husstand.personer || []), n]);
          setNyPerson('');
        }}>
          <input placeholder="Navn" value={nyPerson} onChange={(e) => setNyPerson(e.target.value)} aria-label="Navn" />
          <button type="submit" className="primær">Legg til</button>
        </form>
      </div>
      <div className="kort skjema">
        <h2>Prøvetid</h2>
        <div className="tekst"><p className="dempet">Varer som er feilregistrert eller lagt inn for å prøve, fjernes under Lager → velg varen → <b>Fjern</b>. Det teller ikke som forbruk eller svinn.</p>
        <p className="dempet">Når dere tar appen i bruk for alvor, kan statistikken startes på nytt. Alt forbruk og svinn til nå regnes da som prøving, og handlelisten lærer bare av det som skjer fra i dag. Lageret blir som det er.</p></div>
        {bekreftNullstill ? (
          <div className="valg">
            <button type="button" className="kastet" onClick={nullstill}>Ja, start statistikken på nytt</button>
            <button type="button" className="lenke" onClick={() => setBekreftNullstill(false)}>Avbryt</button>
          </div>
        ) : (
          <div className="valg"><button type="button" onClick={() => setBekreftNullstill(true)}>Start statistikken på nytt</button></div>
        )}
      </div>
      <div className="kort skjema">
        <h2>Unormale uker</h2>
        <p className="dempet">Handlelisten oppdateres hver torsdag kl. 14. Uker med ferie, reise eller høytid holdes utenfor når forbruket beregnes. Appen finner de fleste selv, men her kan dere markere dem.</p>
        <div className="ukeliste">
          {uker.map((u, i) => (
            <button key={u} type="button" className={unormale.includes(u) ? 'på' : ''} aria-pressed={unormale.includes(u)} onClick={() => veksleUke(u)}>
              <span>{ukeNavn(u, i)}</span><span className="bryterpille" aria-hidden="true" /><small>{unormale.includes(u) ? 'Unormal' : 'Vanlig'}</small>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
