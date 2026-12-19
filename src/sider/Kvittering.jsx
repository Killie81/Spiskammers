import { useEffect, useState } from 'react';
import { supabase, rpc, spørClaude, lastOppBilde } from '../supabase.js';
import { krympBilde, tilBase64 } from '../bilde.js';
import { synligeSteder, kr, leggTilDager, idag, gjettStykkvis } from '../format.js';
import Fotoknapp from '../deler/Fotoknapp.jsx';
import Ikon from '../deler/Ikon.jsx';
import { hentKurv, leggKurvILager, kurvTekst } from '../kurv.js';

export default function Kvittering({ husstand, vis, gåTil }) {
  const [fase, setFase] = useState('start'); // start | leser | liste
  const [k, setK] = useState(null);
  const [linjer, setLinjer] = useState([]);
  const [blob, setBlob] = useState(null);
  const [lagrer, setLagrer] = useState(false);
  // Varer fotografert i handlevogna. De pares med kvitteringslinjene.
  const [kurv, setKurv] = useState([]);
  const [valgKurv, setValgKurv] = useState({}); // kurv-id → 'kjopt' | 'ikke' for varer som ikke ble funnet
  useEffect(() => { hentKurv().then(setKurv).catch(() => {}); }, []);

  const nullstill = () => { setFase('start'); setK(null); setLinjer([]); setBlob(null); setValgKurv({}); hentKurv().then(setKurv).catch(() => {}); };
  const endre = (i, felt, verdi) => setLinjer((ls) => ls.map((l, j) => (j === i ? { ...l, [felt]: verdi } : l)));

  async function påFil(fil) {
    setFase('leser');
    try {
      let bilde, mediaType = 'image/jpeg', b = null;
      if (fil.type === 'application/pdf') {
        bilde = await tilBase64(fil); mediaType = 'application/pdf';
      } else {
        ({ blob: b } = await krympBilde(fil, 2400));
        bilde = await tilBase64(b);
      }
      setBlob(b);
      const r = await spørClaude({
        modus: 'kvittering', bilde, mediaType,
        kurv: kurv.map((x) => ({ id: x.id, navn: x.navn, merke: x.merke, mengde: x.pakning_mengde, enhet: x.pakning_enhet, antall: x.antall })),
      });
      setK(r);
      const brukt = new Set();
      setLinjer((r.linjer || []).map((l) => {
        const kv = l.kurv_id && !brukt.has(l.kurv_id) ? kurv.find((x) => x.id === l.kurv_id) : null;
        if (kv) brukt.add(kv.id);
        return {
          ...l, antall: Math.max(1, parseInt(l.antall, 10) || 1), kurv: kv || null,
          type: kv && l.type !== 'pose' && l.type !== 'pant' ? 'mat' : l.type,
          // Varer som ikke er mat (tannkrem, toalettpapir, lyspærer o.l.) tas med som husholdning.
          lagringssted: kv?.lagringssted || (l.type === 'ikke_mat' ? 'husholdning' : l.lagringssted),
          kategori: l.type === 'ikke_mat' ? 'ikke_mat' : l.kategori,
          med: l.type === 'mat' || l.type === 'ikke_mat' || Boolean(kv),
        };
      }));
      setFase('liste');
    } catch (e) {
      vis(`Kvitteringen kunne ikke leses: ${e.message}`);
      setFase('start');
    }
  }

  const sumLinjer = linjer.reduce((a, l) => a + (typeof l.pris === 'number' ? l.pris : 0), 0);
  const sumOk = typeof k?.total === 'number' ? Math.abs(sumLinjer - k.total) < 1 : null;
  const mat = linjer.map((l, i) => [l, i]).filter(([l]) => l.type === 'mat');
  const ekstra = linjer.filter((l) => l.type === 'pose' || l.type === 'pant');
  const ikkeMat = linjer.map((l, i) => [l, i]).filter(([l]) => l.type === 'ikke_mat');
  const sum = (t) => ekstra.filter((l) => l.type === t).reduce((a, l) => a + (l.pris || 0), 0);

  const brukteKurv = new Set(linjer.filter((l) => l.kurv).map((l) => l.kurv.id));
  const ikkeFunnet = kurv.filter((x) => !brukteKurv.has(x.id));

  async function lagre() {
    setLagrer(true);
    try {
      const dato = /^\d{4}-\d{2}-\d{2}$/.test(k.dato || '') ? k.dato : idag();
      const sti = await lastOppBilde(husstand.id, blob, 'kvittering');
      const { data: kv, error } = await supabase.from('kvittering')
        .insert({ husstand_id: husstand.id, butikk: k.butikk, dato, total: k.total, bilde_sti: sti, tolkning: k })
        .select('id').single();
      if (error) throw new Error(error.message);
      let n = 0;
      for (const l of linjer.filter((x) => x.med && (x.type === 'mat' || x.type === 'ikke_mat'))) {
        // Kilopris fra kvitteringen (løsvekt), eller regnet ut fra pris og vekt.
        const kilopris = Number(l.kilopris) > 0 ? Number(l.kilopris)
          : Number(l.vekt_kg) > 0 && typeof l.pris === 'number' ? l.pris / Number(l.vekt_kg) : null;
        // Fotografert i handlevogna: bildet gir vare, størrelse og dato, kvitteringen gir antall og pris.
        if (l.kurv) {
          n += await leggKurvILager(l.kurv, {
            antall: l.antall, pris: typeof l.pris === 'number' ? l.pris : null, sted: l.lagringssted, kvittering: kv.id,
            holdbarhet: l.holdbarhet_dager ? leggTilDager(dato, l.holdbarhet_dager) : null, kilopris,
          });
          continue;
        }
        const stykk = l.stykkvis ?? gjettStykkvis(l.vare);
        const ider = await rpc('registrer_inn', {
          p_navn: l.vare || l.tekst, p_merke: null, p_ean: null, p_kategori: String(l.kategori || 'annet').split(/[\s(]/)[0],
          p_mengde: stykk ? 1 : l.pakning_mengde ?? null, p_enhet: stykk ? 'stk' : l.pakning_enhet || 'stk', p_sted: l.lagringssted || 'skap',
          p_antall: l.antall, p_andel: 1,
          p_holdbarhet: l.holdbarhet_dager ? leggTilDager(dato, l.holdbarhet_dager) : null,
          p_dato_type: l.holdbarhet_dager ? 'anslag' : null,
          p_pris: typeof l.pris === 'number' ? l.pris : null, p_kvittering: kv.id, p_metode: 'kvittering', p_bilde: null,
        });
        if (stykk && ider?.length) await rpc('sett_stykkvis', { p_pakning: ider[0], p_verdi: true });
        if (kilopris && ider?.length) await rpc('sett_kilopris', { p_ider: ider, p_kilopris: kilopris });
        n += l.antall;
      }
      const utgifter = ekstra.map((l) => ({ husstand_id: husstand.id, kvittering_id: kv.id, type: l.type, tekst: l.tekst, antall: l.antall, belop: l.pris || 0, dato }));
      if (utgifter.length) {
        const { error: e2 } = await supabase.from('utgift').insert(utgifter);
        if (e2) throw new Error(e2.message);
      }
      // Fotografert, men ikke funnet på kvitteringen: det dere valgte.
      for (const x of ikkeFunnet) {
        if (valgKurv[x.id] === 'kjopt') n += await leggKurvILager(x);
        else if (valgKurv[x.id] === 'ikke') await rpc('avslutt_kurv', { p_kurv: x.id, p_status: 'ikke_kjopt' });
      }
      // Avstem handlelisten mot det som faktisk ble kjøpt.
      let avstemt = null;
      try { avstemt = await rpc('avstem_handleliste', { p_kvittering: kv.id }); } catch { /* listen kan avstemmes senere */ }
      const tekst = avstemt && (avstemt.kjopt || avstemt.flagget)
        ? ` · handlelisten: ${avstemt.kjopt} kjøpt${avstemt.flagget ? `, ${avstemt.flagget} må sjekkes` : ''}` : '';
      vis(`${n} pakninger lagt inn fra ${k.butikk || 'kvitteringen'}${tekst}`);
      nullstill();
      if (avstemt?.flagget && gåTil) gåTil('handle');
    } catch (e) {
      vis(`Kunne ikke lagre: ${e.message}`);
    }
    setLagrer(false);
  }

  const rad = ([l, i]) => (
    <div key={i} className={`linje${l.med ? '' : ' av'}${l.sikker === false ? ' usikker' : ''}`}>
      <input type="checkbox" checked={l.med} aria-label="Ta med" onChange={(e) => endre(i, 'med', e.target.checked)} />
      <input value={l.vare || ''} aria-label="Vare" onChange={(e) => endre(i, 'vare', e.target.value)} />
      <input type="number" min="1" max="99" value={l.antall} aria-label="Antall" onChange={(e) => endre(i, 'antall', Math.max(1, parseInt(e.target.value, 10) || 1))} />
      <select value={l.lagringssted || 'skap'} aria-label="Lagringssted" onChange={(e) => endre(i, 'lagringssted', e.target.value)}>
        {synligeSteder().map(([id, navn]) => <option key={id} value={id}>{navn}</option>)}
      </select>
      <span className="pris">{kr(l.pris)}</span>
      {l.kurv && <span className="rå kurvinfo"><Ikon navn="kamera" størrelse={13} /> Fra handlevogna: {kurvTekst(l.kurv)}</span>}
      <span className="rå">«{l.tekst}»{l.holdbarhet_dager ? ` · holder ca. ${l.holdbarhet_dager} d` : ''}{l.sikker === false && <em>Sjekk</em>}</span>
    </div>
  );

  if (fase === 'start') {
    return (
      <div className="kolonne">
        <Fotoknapp tekst="Ta bilde av kvitteringen" undertekst={kurv.length ? `${kurv.length} varer fra handlevogna pares med kvitteringen` : 'Hele handlelaget registreres på én gang'} onFil={påFil} ikon="kvittering" />
        <Fotoknapp tekst="Velg bilde eller PDF" onFil={påFil} kamera={false} aksepter="image/*,application/pdf" klasse="sekundær" ikon="bilde" />
        <p className="dempet">Legg kvitteringen flatt i godt lys. Lange kvitteringer kan tas i to bilder.</p>
      </div>
    );
  }
  if (fase === 'leser') return <p className="midt"><span className="spinn" /> Tolker kvitteringen …</p>;

  return (
    <div className="kort kvittering">
      <div className="hode"><h2>{k.butikk || 'Kvittering'}</h2><span className="dempet">{k.dato}</span></div>
      <div className="linjer">{mat.map(rad)}</div>
      {ekstra.length > 0 && (
        <div className="ekstra">
          <h3>Poser og pant</h3>
          {ekstra.map((l, i) => (
            <div key={i} className="ekstralinje"><span>{l.type === 'pose' ? 'Bærepose' : 'Pant'} · «{l.tekst}»{l.antall > 1 ? ` × ${l.antall}` : ''}</span><span className="pris">{kr(l.pris)} kr</span></div>
          ))}
          <div className="ekstralinje sum"><span>Poser {kr(sum('pose'))} kr · pant {kr(sum('pant'))} kr</span></div>
        </div>
      )}
      {ikkeMat.length > 0 && (
        <div className="ekstra">
          <h3>Husholdning og annet ({ikkeMat.length})</h3>
          <p className="dempet">Legges i Husholdning. Fjern haken på det som ikke skal registreres, f.eks. klær.</p>
          <div className="linjer">{ikkeMat.map(rad)}</div>
        </div>
      )}
      {ikkeFunnet.length > 0 && (
        <div className="ekstra kurv-ikke-funnet">
          <h3>Fotografert i handlevogna, men ikke funnet på kvitteringen</h3>
          {ikkeFunnet.map((x) => (
            <div key={x.id} className="ekstralinje">
              <span><b>{x.navn}</b>{x.antall > 1 ? ` × ${x.antall}` : ''}<small className="dempet"> {kurvTekst(x)}</small></span>
              <span className="valg">
                <button type="button" className={valgKurv[x.id] === 'kjopt' ? 'på' : ''} onClick={() => setValgKurv({ ...valgKurv, [x.id]: 'kjopt' })}>Kjøpt likevel</button>
                <button type="button" className={valgKurv[x.id] === 'ikke' ? 'på' : ''} onClick={() => setValgKurv({ ...valgKurv, [x.id]: 'ikke' })}>Ikke kjøpt</button>
              </span>
            </div>
          ))}
          <p className="dempet">Varer uten valg blir liggende i kurven til senere.</p>
        </div>
      )}
      <p className={sumOk === false ? 'feil' : 'dempet'}>
        Linjesum {kr(sumLinjer)} kr{typeof k.total === 'number' ? ` mot kvitteringens ${kr(k.total)} kr – ${sumOk ? 'stemmer' : 'avvik, noe kan mangle'}` : ''}
      </p>
      <div className="valg">
        <button type="button" className="primær" disabled={lagrer} onClick={lagre}>{lagrer ? 'Lagrer …' : `Legg inn ${linjer.filter((l) => l.med).length} varer`}</button>
        <button type="button" className="lenke" onClick={nullstill}>Avbryt</button>
      </div>
    </div>
  );
}
