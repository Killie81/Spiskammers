import { useEffect, useState } from 'react';
import { supabase, hentLager, rpc } from '../supabase.js';
import { stedNavn, prosent, fristDager, grupper, sorterLager, TYPER, typeNavn, kjellerFrist } from '../format.js';
import { Restbar, Holdbar } from '../deler/Rest.jsx';
import UttakBekreft from '../deler/UttakBekreft.jsx';
import ProsentVelger from '../deler/ProsentVelger.jsx';
import DatoFelt from '../deler/DatoFelt.jsx';
import Ikon, { StedMerke } from '../deler/Ikon.jsx';
import StedVelger, { tellPerSted } from '../deler/StedVelger.jsx';

export default function Lager({ husstand, vis, startSted = 'alle' }) {
  const [lager, setLager] = useState(null);
  const [sted, setSted] = useState(startSted);
  const [søk, setSøk] = useState('');
  const [åpen, setÅpen] = useState(null);
  const [handling, setHandling] = useState(null); // uttak | flytt | fjern

  const last = () => hentLager().then(setLager).catch((e) => vis(e.message));
  useEffect(() => { last(); }, []);

  if (!lager) return <p className="midt"><span className="spinn" /></p>;

  const snart = lager.filter((p) => { const d = fristDager(p); return d != null && d <= 2; });
  const vist = sorterLager(grupper(lager))
    .filter((p) => sted === 'alle' || p.sted === sted)
    .filter((p) => !søk.trim() || `${p.navn} ${p.merke || ''}`.toLowerCase().includes(søk.trim().toLowerCase()));

  const lukk = () => { setÅpen(null); setHandling(null); last(); };

  // Prøvetid/feilregistrering: fjernes uten å telle som forbruk eller svinn.
  async function fjern(pakninger) {
    try {
      const ider = await rpc('fjern_pakninger', { p_ider: pakninger.map((p) => p.id) });
      vis(`${pakninger.length > 1 ? `${pakninger.length} × ` : ''}${åpen.navn} fjernet – teller ikke i statistikken`,
        async () => { for (const h of ider) await rpc('angre_hendelse', { p_hendelse: h }); last(); });
      lukk();
    } catch (e) { vis(`Kunne ikke fjerne: ${e.message}`); }
  }

  async function endreType(type) {
    const { error } = await supabase.from('produkt').update({ kategori: type }).eq('id', åpen.produkt_id);
    if (error) return vis(`Kunne ikke endre type: ${error.message}`);
    setÅpen({ ...åpen, kategori: type });
    hentLager().then(setLager);
  }

  async function flytt(til) {
    try {
      // En sammenslått linje flyttes samlet.
      for (const p of åpen.pakninger || [åpen]) await rpc('flytt_pakning', { p_pakning: p.id, p_sted: til });
      vis(`${åpen.antall > 1 ? `${åpen.antall} × ` : ''}${åpen.navn} flyttet til ${stedNavn(til)}`);
      lukk();
    } catch (e) { vis(`Kunne ikke flytte: ${e.message}`); }
  }

  // Kjøleskapet i kjelleren er midlertidig: fra onsdagen nærmest 12. januar skal det tømmes.
  const iKjeller = (lager || []).filter((p) => p.sted === 'kjoleskap_kjeller');
  const nå = new Date();
  const tømKjeller = iKjeller.length > 0 && nå.getMonth() === 0 && nå.toLocaleDateString('sv-SE') >= kjellerFrist(nå);
  async function flyttKjeller() {
    try {
      for (const p of iKjeller) await rpc('flytt_pakning', { p_pakning: p.id, p_sted: 'kjoleskap' });
      vis(`${iKjeller.length} ${iKjeller.length === 1 ? 'vare' : 'varer'} flyttet til Kjøleskap`);
      last();
    } catch (e) { vis(`Kunne ikke flytte: ${e.message}`); }
  }

  return (
    <section className="lager">
      {tømKjeller && (
        <div className="kort kjellervarsel">
          <h3>Tøm kjøleskapet i kjelleren</h3>
          <p className="dempet">Det midlertidige kjøleskapet skal tas ned etter jul. Dette står der fortsatt:</p>
          <ul>{grupper(iKjeller).map((p) => <li key={p.id}>{p.antall > 1 ? `${p.antall} × ` : ''}{p.navn}</li>)}</ul>
          <div className="valg">
            <button type="button" className="primær" onClick={flyttKjeller}>Flytt alt til Kjøleskap</button>
            <button type="button" className="lenke" onClick={() => setSted('kjoleskap_kjeller')}>Vis varene</button>
          </div>
        </div>
      )}
      {snart.length > 0 && (
        <div className="banner">
          <Ikon navn="klokke" størrelse={22} />
          <span><b>{snart.length} {snart.length === 1 ? 'vare går' : 'varer går'} ut innen to dager:</b> {snart.map((p) => p.navn).join(', ')}</span>
        </div>
      )}
      <StedVelger valgt={sted} onVelg={setSted} tall={tellPerSted(lager)} medAlle klasse="klebrig" />
      <label className="søkefelt bred"><Ikon navn="søk" størrelse={18} /><input type="search" placeholder="Søk i lageret" value={søk} onChange={(e) => setSøk(e.target.value)} /></label>

      {åpen && (
        <div className="ark" role="dialog" aria-label={åpen.navn}>
          {handling === 'rediger' ? (
            <Redigering vare={åpen} vis={vis} onFerdig={lukk} onAvbryt={() => setHandling(null)} />
          ) : handling === 'uttak' ? (
            <UttakBekreft pakning={åpen} lager={lager} foto={null} husstand={husstand} metode="manuelt" vis={vis} onFerdig={lukk} onAvbryt={() => setHandling(null)} />
          ) : (
            <div className="kort">
              <h2>{åpen.navn}{åpen.antall > 1 && <span className="antall"> · {åpen.antall} stk</span>}</h2>
              <p className="dempet">{stedNavn(åpen.sted)} · {åpen.stykkvis ? `${åpen.antall} stk` : `${prosent(åpen.andel)}`} igjen · <Holdbar dato={åpen.holdbarhet} type={åpen.dato_type} vare={åpen} />{åpen.apnet_av && <> · åpnet av {åpen.apnet_av}</>}</p>
              {handling === 'fjern' ? (
                <div className="fjern">
                  <p>Fjernes fra lageret uten å telle som forbruk eller svinn. Bruk dette for feilregistreringer og prøving.</p>
                  <div className="valg">
                    <button type="button" className="kastet" onClick={() => fjern([åpen])}>{åpen.antall > 1 ? 'Fjern 1' : 'Fjern'}</button>
                    {åpen.antall > 1 && <button type="button" className="kastet" onClick={() => fjern(åpen.pakninger)}>Fjern alle {åpen.antall}</button>}
                    <button type="button" className="lenke" onClick={() => setHandling(null)}>Tilbake</button>
                  </div>
                </div>
              ) : handling === 'flytt' ? (
                <>
                  <p className="dempet">Flytt til:</p>
                  <StedVelger valgt={åpen.sted} onVelg={(id) => (id !== åpen.sted ? flytt(id) : setHandling(null))} />
                  <button type="button" className="lenke" onClick={() => setHandling(null)}>Tilbake</button>
                </>
              ) : (
                <div className="valg">
                  <button type="button" onClick={() => setHandling('rediger')}><Ikon navn="blyant" størrelse={18} /> Rediger</button>
                  <button type="button" className="primær" onClick={() => setHandling('uttak')}>{åpen.antall > 1 && !åpen.stykkvis ? 'Ta ut én' : 'Ta ut'}</button>
                  <button type="button" onClick={() => setHandling('flytt')}>{åpen.antall > 1 ? `Flytt alle ${åpen.antall}` : 'Flytt'}</button>
                  <button type="button" onClick={() => setHandling('fjern')}>Fjern</button>
                  <button type="button" className="lenke" onClick={lukk}>Lukk</button>
                </div>
              )}
              {!handling && (
                <label className="type-valg">Type
                  <select value={åpen.kategori || 'annet'} onChange={(e) => endreType(e.target.value)}>
                    {TYPER.map(([k, n]) => <option key={k} value={k}>{n}</option>)}
                  </select>
                </label>
              )}
            </div>
          )}
        </div>
      )}

      <ul className="liste">
        {vist.map((p, i) => {
          const forrige = vist[i - 1];
          const nyttSted = sted === 'alle' && (!forrige || forrige.sted !== p.sted);
          const nyType = !forrige || nyttSted || forrige.sted !== p.sted || (forrige.kategori || 'annet') !== (p.kategori || 'annet');
          return [
            nyttSted && <li key={`s-${p.sted}`} className="seksjon-sted"><StedMerke sted={p.sted} /> {stedNavn(p.sted)}</li>,
            nyType && <li key={`t-${p.sted}-${p.kategori}`} className="seksjon-type">{typeNavn(p.kategori || 'annet')}</li>,
          <li key={p.id} className="med-rediger">
            <button type="button" aria-label={`Rediger ${p.navn}`} className="rediger-knapp" onClick={() => { setÅpen(p); setHandling('rediger'); }}><Ikon navn="blyant" størrelse={18} /></button>
            <button type="button" onClick={() => { setÅpen(p); setHandling(null); }}>
              <StedMerke sted={p.sted} />
              <span className="navn"><b>{p.navn}{p.antall > 1 && !p.stykkvis && <span className="antall"> · {p.antall} stk</span>}</b><small className="dempet">{[p.merke, p.apnet_av && `åpnet av ${p.apnet_av}`].filter(Boolean).join(' · ')}</small></span>
              <span className="rest">{p.stykkvis ? <small className="dempet">{p.antall} stk</small> : <><Restbar andel={Number(p.andel)} /><small className="dempet">{prosent(p.andel)}</small></>}</span>
              <Holdbar dato={p.holdbarhet} type={p.dato_type} vare={p} liste />
            </button>
          </li>,
          ];
        })}
        {!vist.length && <li className="dempet tom">Ingenting her.</li>}
      </ul>
    </section>
  );
}

// Rediger antall, mengde igjen og dato. Endringene teller ikke i statistikken.
function Redigering({ vare, vis, onFerdig, onAvbryt }) {
  const startAndel = Math.round(Number(vare.andel) * 100);
  const [antall, setAntall] = useState(vare.antall || 1);
  const [andel, setAndel] = useState(startAndel);
  const [dato, setDato] = useState(vare.holdbarhet || '');
  const [lagrer, setLagrer] = useState(false);
  const ider = (vare.pakninger || [vare]).map((p) => p.id);

  async function lagre() {
    setLagrer(true);
    try {
      await rpc('rediger_pakninger', {
        p_ider: ider,
        p_antall: antall !== (vare.antall || 1) ? antall : null,
        p_andel: !vare.stykkvis && andel !== startAndel ? Math.max(andel, 5) / 100 : null,
        p_sett_dato: dato !== (vare.holdbarhet || ''),
        p_holdbarhet: dato || null,
      });
      vis(`${vare.navn} er oppdatert`);
      onFerdig();
    } catch (e) { vis(`Kunne ikke lagre: ${e.message}`); setLagrer(false); }
  }

  return (
    <div className="kort skjema rediger">
      <h2>Rediger {vare.navn}</h2>
      <span className="etikett">{vare.stykkvis ? 'Antall stk' : 'Antall pakninger'}</span>
      <div className="teller">
        <button type="button" aria-label="Færre" disabled={antall <= 1} onClick={() => setAntall(antall - 1)}>−</button>
        <b>{antall}</b>
        <button type="button" aria-label="Flere" onClick={() => setAntall(Math.min(99, antall + 1))}>+</button>
      </div>
      {!vare.stykkvis && (
        <ProsentVelger verdi={andel / 100} onEndre={(x) => setAndel(Math.round(x * 100))} valg={[100, 75, 50, 25]}
          etikett={(vare.antall || 1) > 1 ? 'Mengde igjen (gjelder alle)' : 'Mengde igjen'} />
      )}
      <DatoFelt verdi={dato} onEndre={setDato} />
      {dato && <button type="button" className="lenke venstre" onClick={() => setDato('')}>Fjern datoen</button>}
      <div className="valg">
        <button type="button" className="primær" disabled={lagrer} onClick={lagre}>Lagre</button>
        <button type="button" className="lenke" onClick={onAvbryt}>Avbryt</button>
      </div>
    </div>
  );
}
