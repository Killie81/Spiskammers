import { useMemo, useState } from 'react';
import { supabase } from '../supabase.js';

// Kontroll av handlelisten: finner rader som trolig er samme vare («Banan» og «Bananer», «Sitron» og «Sitroner»)
// og lar familien slå dem sammen med ett navn og samlet antall. Ingen Claude-kall: sammenligningen gjøres i appen.
const norm = (t) => t.toLowerCase().replace(/ø/g, 'o').replace(/[åä]/g, 'a').replace(/æ/g, 'ae').replace(/ö/g, 'o');
// Ordstammer: «Bananer» → «banan», «Epler»/«eple» → «epl», «Gulrøtter» → «gulrott». Korte ord (AA, AAA) beholdes som de er.
const stammer = (t) => norm(t).split(/[^a-z0-9é]+/).filter((w) => w.length >= 2)
  .map((w) => (w.length >= 4 ? w.replace(/(ene|er|ar|en|e|r)$/, '') : w));

// Samme ord med ulik bøying: like stammer, eller nesten like (maks to bokstaver ekstra på slutten).
const ligner = (w, x) => w === x || (Math.min(w.length, x.length) >= 4 && Math.abs(w.length - x.length) <= 2 && (x.startsWith(w) || w.startsWith(x)));

export function erLike(a, b) {
  const sa = stammer(a); const sb = stammer(b);
  if (!sa.length || !sb.length) return false;
  const kort = sa.length <= sb.length ? sa : sb;
  const lang = sa.length <= sb.length ? sb : sa;
  // Alle ord i det korteste navnet må finnes i det lengste, og det lengste kan ha høyst ett ord mer
  // («Løk» ↔ «Gul løk», «Kjøttdeig» ↔ «Kjøttdeig storfe»), men ikke «Melk» ↔ «Melkesjokolade».
  return lang.length - kort.length <= 1 && kort.every((w) => lang.some((x) => ligner(w, x)));
}

const AVVIST = 'spiskammers.ikke-dobbelt';
const hentAvvist = () => { try { return JSON.parse(localStorage.getItem(AVVIST) || '[]'); } catch { return []; } };
const nøkkel = (rader) => rader.map((r) => norm(r.navn)).sort().join('|');

export function finnDobbelte(varer) {
  // En gruppe er rader der alle ligner på alle (så «Philadelphia light» og «Philadelphia naturell» ikke slås sammen via «Philadelphia»).
  const grupper = [];
  for (const v of varer.filter((x) => !x.avkrysset)) {
    const g = grupper.find((gr) => gr.every((r) => erLike(r.navn, v.navn)));
    if (g) g.push(v); else grupper.push([v]);
  }
  const avvist = new Set(hentAvvist());
  return grupper.filter((g) => g.length > 1 && !avvist.has(nøkkel(g)));
}

export default function ListeKontroll({ varer, vis, onFerdig }) {
  const funnet = useMemo(() => finnDobbelte(varer), [varer]);
  const [valg, setValg] = useState(() => funnet.map((g) => ({
    navn: [...g].sort((a, b) => b.antall - a.antall || a.navn.length - b.navn.length)[0].navn,
    antall: g.reduce((s, v) => s + (v.antall || 1), 0),
    ferdig: false,
  })));
  const [lagrer, setLagrer] = useState(null);

  async function slåSammen(n) {
    const g = funnet[n]; const v = valg[n];
    setLagrer(n);
    try {
      const behold = g.find((r) => r.navn === v.navn) || g[0];
      const notater = [...new Set(g.map((r) => r.begrunnelse).filter(Boolean))].join(' · ') || null;
      const { error } = await supabase.from('handleliste_vare').update({ navn: v.navn, antall: v.antall, begrunnelse: notater }).eq('id', behold.id);
      if (error) throw error;
      const bort = g.filter((r) => r.id !== behold.id).map((r) => r.id);
      const { error: e2 } = await supabase.from('handleliste_vare').update({ status: 'fjernet' }).in('id', bort);
      if (e2) throw e2;
      setValg((vs) => vs.map((x, k) => (k === n ? { ...x, ferdig: 'slått sammen' } : x)));
    } catch (e) { vis(`Kunne ikke slå sammen: ${e.message}`); }
    setLagrer(null);
  }

  function ikkeDobbelt(n) {
    try { localStorage.setItem(AVVIST, JSON.stringify([...hentAvvist(), nøkkel(funnet[n])].slice(-200))); } catch { /* ok */ }
    setValg((vs) => vs.map((x, k) => (k === n ? { ...x, ferdig: 'beholdt' } : x)));
  }

  const endre = (n, felt) => setValg((vs) => vs.map((x, k) => (k === n ? { ...x, ...felt } : x)));
  const gjenstår = valg.filter((v) => !v.ferdig).length;

  return (
    <div className="ark" role="dialog" aria-label="Kontroll av handlelisten">
      <div className="kort listekontroll">
        <h2>Kontroll av handlelisten</h2>
        {!funnet.length ? (
          <p>Fant ingen dobbeltføringer. 👍</p>
        ) : (
          <>
            <p className="dempet">{funnet.length} {funnet.length === 1 ? 'vare ser ut' : 'varer ser ut'} til å stå flere ganger. Velg navnet som skal stå igjen og samlet antall.</p>
            <ul>
              {funnet.map((g, n) => (
                <li key={g.map((r) => r.id).join()} className={valg[n].ferdig ? 'ferdig' : ''}>
                  {valg[n].ferdig ? (
                    <span className="dempet">{valg[n].ferdig === 'slått sammen' ? `✓ ${valg[n].navn} × ${valg[n].antall}` : `Beholdt hver for seg: ${g.map((r) => r.navn).join(', ')}`}</span>
                  ) : (
                    <>
                      <div className="kontroll-navn" role="radiogroup">
                        {g.map((r) => (
                          <label key={r.id}>
                            <input type="radio" name={`navn-${n}`} checked={valg[n].navn === r.navn} onChange={() => endre(n, { navn: r.navn })} />
                            <span>{r.navn} <small>× {r.antall}{r.begrunnelse ? ` · ${r.begrunnelse}` : ''}</small></span>
                          </label>
                        ))}
                      </div>
                      <div className="valg">
                        <span className="teller liten">
                          <button type="button" aria-label="Færre" disabled={valg[n].antall <= 1} onClick={() => endre(n, { antall: valg[n].antall - 1 })}>−</button>
                          <b>{valg[n].antall}</b>
                          <button type="button" aria-label="Flere" onClick={() => endre(n, { antall: valg[n].antall + 1 })}>+</button>
                        </span>
                        <button type="button" className="primær" disabled={lagrer != null} onClick={() => slåSammen(n)}>{lagrer === n ? 'Slår sammen …' : 'Slå sammen'}</button>
                        <button type="button" className="lenke" onClick={() => ikkeDobbelt(n)}>Ikke samme vare</button>
                      </div>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
        <div className="valg">
          <button type="button" className={gjenstår ? '' : 'primær'} onClick={onFerdig}>{gjenstår && funnet.length ? 'Lukk' : 'Ferdig'}</button>
        </div>
      </div>
    </div>
  );
}
