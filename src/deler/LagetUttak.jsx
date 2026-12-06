import { useEffect, useState } from 'react';
import { rpc, spørClaude } from '../supabase.js';
import { ingrediensTekst } from '../oppskrift.js';
import { prosent, stedNavn } from '../format.js';
import DatoFelt from './DatoFelt.jsx';

// Etter «Vi lagde denne i dag»: Claude regner ut hvor mye som gikk med fra hver pakning.
// Familien ser over og retter før noe tas ut. Små mengder (salt, krydder, ts) trekkes ikke.
// sjekk = ingredienser med treff i lageret (grupperte lagerrader), faktor = porsjoner / oppskriftens porsjoner.
export default function LagetUttak({ o, sjekk, porsjoner, faktor, vis, onFerdig, onAvbryt }) {
  const [rader, setRader] = useState(null);
  const [lagrer, setLagrer] = useState(false);

  useEffect(() => {
    let aktiv = true;
    const brukt = sjekk.filter((i) => i.status === 'har' && i.treff);
    const pakninger = [];
    for (const i of brukt) {
      for (const p of i.treff.pakninger || [i.treff]) {
        if (pakninger.some((x) => x.id === p.id)) continue;
        pakninger.push({ ...p, ingrediens: ingrediensTekst(i, faktor) });
      }
    }
    if (!pakninger.length) { setRader([]); return undefined; }
    // Stykkvarer sendes som én rad med antall stk, de andre én rad per pakning (åpnede først).
    const tilClaude = [];
    for (const p of pakninger) {
      if (p.stykkvis) {
        if (tilClaude.some((x) => x.stykkvis && x.produkt_id === p.produkt_id && x.sted === p.sted)) continue;
        tilClaude.push({ ...p, stk: pakninger.filter((x) => x.produkt_id === p.produkt_id && x.sted === p.sted).length });
      } else tilClaude.push(p);
    }
    tilClaude.sort((a, b) => Number(a.andel) - Number(b.andel));
    spørClaude({
      modus: 'uttak_plan', rett: o.navn, porsjoner,
      ingredienser: brukt.map((i) => ingrediensTekst(i, faktor)),
      pakninger: tilClaude.map((p) => ({ id: p.id, navn: p.navn, mengde: p.pakning_mengde, enhet: p.pakning_enhet, andel: Number(p.andel), stykkvis: !!p.stykkvis, stk: p.stk })),
    }).then((r) => {
      if (!aktiv) return;
      setRader((r.uttak || []).map((u) => {
        const p = tilClaude.find((x) => x.id === u.id);
        if (!p) return null;
        const åpnes = !p.stykkvis && !p.apnet && Number(u.igjen) > 0 && p.sted !== 'fryser';
        const d = new Date(); d.setDate(d.getDate() + (p.apnet_dager ?? 14));
        const forslag = d.toLocaleDateString('sv-SE');
        return {
          p, med: true,
          igjen: p.stykkvis ? null : Math.max(0, Math.min(Number(p.andel), Math.round(Number(u.igjen) * 20) / 20)),
          stk: p.stykkvis ? Math.max(1, Math.min(p.stk, Number(u.stk) || 1)) : null,
          dato: åpnes ? (p.holdbarhet && p.holdbarhet < forslag ? p.holdbarhet : forslag) : null,
        };
      }).filter(Boolean));
    }).catch((e) => { if (aktiv) { vis(`Fikk ikke regnet ut uttaket: ${e.message}`); setRader([]); } });
    return () => { aktiv = false; };
  }, [o, sjekk, porsjoner, faktor, vis]);

  const endre = (n, felt) => setRader((r) => r.map((x, k) => (k === n ? { ...x, ...felt } : x)));

  async function taUt() {
    setLagrer(true);
    const ider = [];
    try {
      for (const r of rader.filter((x) => x.med)) {
        if (r.p.stykkvis) {
          ider.push(...await rpc('ta_ut_stk', { p_pakning: r.p.id, p_antall: r.stk, p_type: 'forbruk', p_metode: 'oppskrift', p_bilde: null }));
        } else if (r.igjen < Number(r.p.andel)) {
          ider.push(await rpc('registrer_uttak', { p_pakning: r.p.id, p_ny_andel: r.igjen, p_type: 'forbruk', p_metode: 'oppskrift', p_bilde: null }));
          if (r.dato && r.igjen > 0 && r.dato !== r.p.holdbarhet) await rpc('sett_apnet_dato', { p_pakning: r.p.id, p_dato: r.dato });
        }
      }
      vis(`Tok ut ${ider.length ? 'det dere brukte' : 'ingenting'} til ${o.navn}`, async () => { for (const h of ider) await rpc('angre_hendelse', { p_hendelse: h }); });
      onFerdig();
    } catch (e) {
      vis(`Kunne ikke ta ut alt: ${e.message}`);
      setLagrer(false);
    }
  }

  return (
    <div className="ark" role="dialog" aria-label="Ta ut fra lageret">
      <div className="kort laget-uttak">
        <h2>Ta ut fra lageret</h2>
        <p className="dempet">{o.navn} · {porsjoner} porsjoner. Rett tallene hvis dere brukte mer eller mindre. Krydder og små mengder trekkes ikke.</p>
        {!rader && <p className="midt"><span className="spinn" /> Regner ut hva som gikk med …</p>}
        {rader && !rader.length && <p>Fant ingen lagervarer å ta ut.</p>}
        {rader && rader.length > 0 && (
          <ul>
            {rader.map((r, n) => (
              <li key={r.p.id} className={r.med ? '' : 'av'}>
                <label className="rad-topp">
                  <input type="checkbox" checked={r.med} onChange={() => endre(n, { med: !r.med })} />
                  <span><b>{r.p.navn}</b><small>{stedNavn(r.p.sted)} · {r.p.stykkvis ? `${r.p.stk} stk nå` : `${prosent(r.p.andel)} igjen nå`}</small></span>
                </label>
                {r.med && (r.p.stykkvis ? (
                  <div className="teller liten">
                    <button type="button" aria-label="Færre" disabled={r.stk <= 1} onClick={() => endre(n, { stk: r.stk - 1 })}>−</button>
                    <b>{r.stk} stk</b>
                    <button type="button" aria-label="Flere" disabled={r.stk >= r.p.stk} onClick={() => endre(n, { stk: r.stk + 1 })}>+</button>
                  </div>
                ) : (
                  <>
                    <div className="teller liten">
                      <button type="button" aria-label="Mindre igjen" disabled={r.igjen <= 0} onClick={() => endre(n, { igjen: Math.max(0, Math.round((r.igjen - 0.1) * 10) / 10) })}>−</button>
                      <b>{r.igjen === 0 ? 'tom' : `${prosent(r.igjen)} igjen`}</b>
                      <button type="button" aria-label="Mer igjen" disabled={r.igjen >= Number(r.p.andel)} onClick={() => endre(n, { igjen: Math.min(Number(r.p.andel), Math.round((r.igjen + 0.1) * 10) / 10) })}>+</button>
                    </div>
                    {r.dato && r.igjen > 0 && <DatoFelt etikett="Åpnet – holdbar til" verdi={r.dato} onEndre={(d) => endre(n, { dato: d })} />}
                  </>
                ))}
              </li>
            ))}
          </ul>
        )}
        <div className="valg">
          <button type="button" className="primær" disabled={!rader || lagrer || !rader.some((r) => r.med)} onClick={taUt}>{lagrer ? 'Tar ut …' : 'Ta ut'}</button>
          <button type="button" className="lenke" onClick={onAvbryt}>Ikke nå</button>
        </div>
      </div>
    </div>
  );
}
