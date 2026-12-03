import { useEffect, useState } from 'react';
import { supabase, rpc, spørClaude } from '../supabase.js';
import { krympBilde, tilBase64 } from '../bilde.js';
import { avdelingNavn, avdelingRekke } from '../format.js';
import Fotoknapp from './Fotoknapp.jsx';
import Ikon from './Ikon.jsx';

// Lim inn en hel handleliste (fra Notater, en annen app eller en lapp), eller bruk en lagret fast liste.
export default function ListeImport({ husstand, vis, onFerdig, onLukk }) {
  const [fase, setFase] = useState('start'); // start | leser | forhånd
  const [tekst, setTekst] = useState('');
  const [varer, setVarer] = useState([]);
  const [maler, setMaler] = useState([]);
  const [malNavn, setMalNavn] = useState('');
  const [lagreMal, setLagreMal] = useState(false);
  const [lagrer, setLagrer] = useState(false);

  useEffect(() => {
    supabase.from('handleliste_mal').select('*').order('navn').then(({ data }) => setMaler(data || []));
  }, []);

  const tilForhånd = (liste, navn = '') => {
    setVarer(liste.map((v) => ({ ...v, antall: Math.max(1, parseInt(v.antall, 10) || 1), valgt: true })));
    setMalNavn(navn);
    setFase('forhånd');
  };

  async function tolk(body) {
    setFase('leser');
    try {
      const r = await spørClaude({ modus: 'liste', ...body });
      if (!r.varer?.length) throw new Error('fant ingen varer');
      // Første linje er ofte navnet på listen («Julehandel»).
      const første = (tekst.split('\n').map((l) => l.trim()).find(Boolean) || '').replace(/^#+|#+$/g, '').trim();
      const ligner = første && !r.varer.some((v) => v.navn.toLowerCase() === første.toLowerCase()) && første.length < 30 ? første : '';
      tilForhånd(r.varer, ligner);
      setLagreMal(Boolean(ligner));
    } catch (e) {
      vis(`Kunne ikke lese listen: ${e.message}`);
      setFase('start');
    }
  }

  async function påBilde(fil) {
    const { blob } = await krympBilde(fil, 2400);
    tolk({ bilde: await tilBase64(blob) });
  }

  const valgte = varer.filter((v) => v.valgt);
  const endre = (n, felt) => setVarer((vs) => vs.map((v, k) => (k === n ? { ...v, ...felt } : v)));

  async function leggTil() {
    setLagrer(true);
    try {
      const rene = (vs) => vs.map(({ navn, antall, notat, avdeling }) => ({ navn, antall, notat: notat || null, avdeling: avdeling || null }));
      const n = await rpc('legg_til_mange', { p_varer: rene(valgte) });
      if (lagreMal && malNavn.trim()) {
        const finnes = maler.find((m) => m.navn.toLowerCase() === malNavn.trim().toLowerCase());
        const { error } = finnes
          ? await supabase.from('handleliste_mal').update({ varer: rene(varer) }).eq('id', finnes.id)
          : await supabase.from('handleliste_mal').insert({ husstand_id: husstand.id, navn: malNavn.trim(), varer: rene(varer) });
        if (error) vis(`Listen ble ikke lagret: ${error.message}`);
      }
      vis(`${n} varer lagt på handlelisten${lagreMal && malNavn.trim() ? ` · «${malNavn.trim()}» er lagret` : ''}`);
      onFerdig();
    } catch (e) {
      vis(`Kunne ikke legge til: ${e.message}`);
      setLagrer(false);
    }
  }

  async function slettMal(m) {
    const { error } = await supabase.from('handleliste_mal').delete().eq('id', m.id);
    if (error) return vis(error.message);
    setMaler((ms) => ms.filter((x) => x.id !== m.id));
  }

  return (
    <div className="ark" role="dialog" aria-label="Lim inn liste">
      <div className="kort skjema liste-import">
        {fase === 'leser' && <p className="leser"><span className="spinn" /> Claude leser listen …</p>}

        {fase === 'start' && (
          <>
            <h2>Lim inn liste</h2>
            {maler.length > 0 && (
              <>
                <span className="etikett">Faste lister</span>
                <ul className="maler">
                  {maler.map((m) => (
                    <li key={m.id}>
                      <button type="button" onClick={() => tilForhånd(m.varer, m.navn)}>
                        <b>{m.navn}</b><small className="dempet">{m.varer.length} varer</small>
                      </button>
                      <button type="button" className="lenke" aria-label={`Slett ${m.navn}`} onClick={() => slettMal(m)}><Ikon navn="kryss" størrelse={18} /></button>
                    </li>
                  ))}
                </ul>
              </>
            )}
            <label>Lim inn listen her
              <textarea rows={8} placeholder={'Julehandel\n- vårløk\n- seterrømme 2\n- bananer 5 stk'} value={tekst} onChange={(e) => setTekst(e.target.value)} />
            </label>
            <div className="valg">
              <button type="button" className="primær" disabled={!tekst.trim()} onClick={() => tolk({ tekst })}>Les listen</button>
              <button type="button" className="lenke" onClick={onLukk}>Avbryt</button>
            </div>
            <Fotoknapp tekst="Ta bilde av en lapp" onFil={påBilde} klasse="sekundær" ikon="kamera" />
          </>
        )}

        {fase === 'forhånd' && (
          <>
            <h2>{malNavn || 'Varer fra listen'}</h2>
            <p className="dempet">{valgte.length} av {varer.length} valgt. Fjern krysset for det dere ikke trenger nå.</p>
            <div className="valg">
              <button type="button" className="lenke" onClick={() => setVarer((vs) => vs.map((v) => ({ ...v, valgt: true })))}>Velg alle</button>
              <button type="button" className="lenke" onClick={() => setVarer((vs) => vs.map((v) => ({ ...v, valgt: false })))}>Velg ingen</button>
            </div>
            <ul className="importliste">
              {varer.map((v, n) => ({ v, n }))
                .sort((a, b) => avdelingRekke(a.v.avdeling) - avdelingRekke(b.v.avdeling) || a.v.navn.localeCompare(b.v.navn, 'nb'))
                .map(({ v, n }, k, alle) => [
                  (k === 0 || alle[k - 1].v.avdeling !== v.avdeling) && <li key={`a-${v.avdeling}-${k}`} className="seksjon-type">{avdelingNavn(v.avdeling)}</li>,
                  <li key={n} className={v.valgt ? '' : 'av'}>
                    <label>
                      <input type="checkbox" checked={v.valgt} onChange={() => endre(n, { valgt: !v.valgt })} />
                      <span><b>{v.navn}</b>{v.notat && <small className="dempet">{v.notat}</small>}</span>
                    </label>
                    <span className="teller liten">
                      <button type="button" aria-label="Færre" onClick={() => endre(n, { antall: Math.max(1, v.antall - 1) })}>−</button>
                      <b>{v.antall}</b>
                      <button type="button" aria-label="Flere" onClick={() => endre(n, { antall: v.antall + 1 })}>+</button>
                    </span>
                  </li>,
                ])}
            </ul>
            <label className="avkryss"><input type="checkbox" checked={lagreMal} onChange={(e) => setLagreMal(e.target.checked)} />
              <span>Lagre som fast liste<small>Bruk den igjen neste gang, f.eks. hver jul</small></span></label>
            {lagreMal && <label>Navn på listen<input value={malNavn} onChange={(e) => setMalNavn(e.target.value)} placeholder="Jul" /></label>}
            <div className="valg">
              <button type="button" className="primær" disabled={lagrer || !valgte.length || (lagreMal && !malNavn.trim())} onClick={leggTil}>
                Legg {valgte.length} på handlelisten
              </button>
              <button type="button" className="lenke" onClick={() => setFase('start')}>Tilbake</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

