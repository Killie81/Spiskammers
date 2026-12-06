import { useEffect, useState } from 'react';
import { rpc } from '../supabase.js';
import { gjettAvdeling } from '../format.js';
import Ikon from './Ikon.jsx';

// Dagen før handledagen (og på handledagen før handletimen): forbruksvarer det er lenge siden dere kjøpte.
export function erSjekkdag(husstand, nå = new Date()) {
  const dag = husstand.handledag ?? 4;
  const time = husstand.handletime ?? 14;
  const iso = nå.getDay() === 0 ? 7 : nå.getDay();
  const dagFør = dag === 1 ? 7 : dag - 1;
  return iso === dagFør || (iso === dag && nå.getHours() < time);
}

const siden = (d) => (d >= 60 ? `${Math.round(d / 30)} mnd siden` : `${d} dager siden`);

export default function ForbruksSjekk({ husstand, vis, onLagtTil, alltid = false }) {
  const [varer, setVarer] = useState([]);
  const [opptatt, setOpptatt] = useState(null);
  useEffect(() => {
    if (!alltid && !erSjekkdag(husstand)) return;
    rpc('forbrukssjekk').then((d) => setVarer(d || [])).catch(() => {});
  }, [husstand, alltid]);
  if (!varer.length) return null;

  const bort = (id) => setVarer((v) => v.filter((x) => x.produkt_id !== id));
  async function harNok(v) {
    setOpptatt(v.produkt_id);
    try { await rpc('forbruk_har_nok', { p_produkt: v.produkt_id }); bort(v.produkt_id); }
    catch (e) { vis(e.message); }
    setOpptatt(null);
  }
  async function påListen(v) {
    setOpptatt(v.produkt_id);
    try {
      await rpc('legg_til_handleliste', { p_navn: v.navn, p_antall: 1, p_avdeling: gjettAvdeling(v.navn) });
      bort(v.produkt_id);
      onLagtTil?.();
    } catch (e) { vis(e.message); }
    setOpptatt(null);
  }

  return (
    <div className="kort forbrukssjekk">
      <h3><Ikon navn="husholdning" størrelse={20} /> Har dere nok av dette?</h3>
      <p className="dempet">Forbruksvarer det er en stund siden dere kjøpte. Sjekk skapet før handlelisten sendes.</p>
      <ul>
        {varer.map((v) => (
          <li key={v.produkt_id}>
            <span><b>{v.navn}</b><small>Kjøpt {siden(v.dager)}{Number(v.i_lager) > 0 ? ' · står på lageret' : ''}</small></span>
            <span className="valg">
              <button type="button" disabled={opptatt === v.produkt_id} onClick={() => harNok(v)}>Har nok</button>
              <button type="button" className="primær" disabled={opptatt === v.produkt_id} onClick={() => påListen(v)}>Sett på listen</button>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
