import { useEffect, useState } from 'react';
import { supabase, rpc, spørClaude } from '../supabase.js';
import { støttes, erIos, erInstallert, aktivtAbonnement, slåPå, slåAv } from '../varsler.js';

export const UKEDAGER = ['Mandag', 'Tirsdag', 'Onsdag', 'Torsdag', 'Fredag', 'Lørdag', 'Søndag'];
export const STANDARD_ANTALL = { 1: 3, 2: 3, 3: 3, 4: 4, 5: 4, 6: 4, 7: 4 };

// Varsler på denne telefonen.
export function Varsler({ husstand, vis }) {
  const [på, setPå] = useState(null);
  const [opptatt, setOpptatt] = useState(false);
  useEffect(() => { aktivtAbonnement().then((a) => setPå(!!a)).catch(() => setPå(false)); }, []);
  const dag = UKEDAGER[((husstand.handledag ?? 4) + 5) % 7].toLowerCase();

  async function bytt() {
    setOpptatt(true);
    try {
      if (på) { await slåAv(); setPå(false); vis('Varsler er slått av på denne telefonen'); }
      else { await slåPå(husstand.id); setPå(true); vis('Varsler er slått på'); }
    } catch (e) { vis(e.message); }
    setOpptatt(false);
  }
  async function test() {
    try { const r = await spørClaude({ modus: 'test_varsel' }); vis(r.sendt ? `Sendte test til ${r.sendt} ${r.sendt === 1 ? 'telefon' : 'telefoner'}` : 'Ingen telefoner har slått på varsler ennå'); }
    catch (e) { vis(e.message); }
  }

  return (
    <div className="kort skjema">
      <h2>Varsler</h2>
      <p className="dempet">Hver {dag} ettermiddag: «Sjekk handlelisten» (forbruksvarer det er lenge siden dere kjøpte) og «Trenger dere middagshjelp neste uke?». Slå på på hver telefon som skal ha varsler.</p>
      {erIos() && !erInstallert() ? (
        <p className="merknad">På iPhone må appen ligge på Hjem-skjermen: trykk Del-knappen i Safari, velg «Legg til på Hjem-skjerm», og åpne Spiskammers derfra. Slå så på varsler her.</p>
      ) : !støttes() ? (
        <p className="merknad">Denne nettleseren støtter ikke varsler.</p>
      ) : (
        <div className="valg">
          <button type="button" className={på ? '' : 'primær'} disabled={på === null || opptatt} onClick={bytt}>
            {på ? 'Slå av på denne telefonen' : 'Slå på varsler'}
          </button>
          {på && <button type="button" onClick={test}>Send et testvarsel</button>}
        </div>
      )}
    </div>
  );
}

// Hvor mange som spiser middag hjemme hver ukedag. Brukes av ukesmenyen.
export function MiddagAntall({ husstand, setHusstand, vis }) {
  const antall = { ...STANDARD_ANTALL, ...(husstand.middag_antall || {}) };
  async function sett(dag, n) {
    const ny = { ...antall, [dag]: Math.max(0, Math.min(12, n)) };
    const { data, error } = await supabase.from('husstand').update({ middag_antall: ny }).eq('id', husstand.id).select().single();
    if (error) return vis(error.message);
    setHusstand(data);
  }
  return (
    <div className="kort skjema">
      <h2>Middag hjemme</h2>
      <p className="dempet">Hvor mange som vanligvis spiser middag hver dag. Ukesmenyen lager mengder etter dette, og dere kan endre for én uke i menyen.</p>
      <ul className="middagsantall">
        {UKEDAGER.map((navn, i) => {
          const d = i + 1;
          return (
            <li key={d}>
              <span>{navn}{d === 4 && <small> · ingen matlaging</small>}{d === 7 && <small> · prepdag</small>}</span>
              <div className="teller liten">
                <button type="button" aria-label={`Færre på ${navn}`} disabled={antall[d] <= 0} onClick={() => sett(d, antall[d] - 1)}>−</button>
                <b>{antall[d]}</b>
                <button type="button" aria-label={`Flere på ${navn}`} onClick={() => sett(d, antall[d] + 1)}>+</button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const andel = (del, av) => (av > 0 ? Math.round((100 * (del || 0)) / av) : null);

// Sunnhet: hvor stor del av matinnkjøpene som er ultraprosessert og proteinrik, denne og forrige måned.
export function Sunnhet() {
  const [m, setM] = useState(null);
  const [fisk, setFisk] = useState(null);
  useEffect(() => {
    rpc('sunnhet', { p_maneder: 2 }).then((d) => setM(d || [])).catch(() => setM([]));
    supabase.from('ukesmeny').select('dager').eq('status', 'godkjent').order('fra', { ascending: false }).limit(1)
      .then(({ data }) => setFisk(data?.[0] ? (data[0].dager || []).filter((d) => d.fisk).length : null));
  }, []);
  if (!m) return null;
  const [nå, før] = m;
  const ultraNå = nå ? andel(Number(nå.ultra), Number(nå.vurdert)) : null;
  const ultraFør = før ? andel(Number(før.ultra), Number(før.vurdert)) : null;
  const proteinNå = nå ? andel(Number(nå.protein), Number(nå.vurdert)) : null;
  const pil = ultraNå != null && ultraFør != null ? (ultraNå < ultraFør ? `ned fra ${ultraFør} %` : ultraNå > ultraFør ? `opp fra ${ultraFør} %` : 'samme som forrige måned') : null;
  return (
    <div className="kort skjema sunnhet">
      <h2>Sunnhet</h2>
      {ultraNå == null ? (
        <p className="dempet">Når varene er vurdert og dere har registrert noen kvitteringer, ser dere her hvor stor del av matinnkjøpene som er ultraprosessert.</p>
      ) : (
        <div className="tall">
          <div className="tallkort"><b>{ultraNå} %</b><span className="dempet">ultraprosessert denne måneden{pil ? ` (${pil})` : ''}</span></div>
          <div className="tallkort"><b>{proteinNå} %</b><span className="dempet">proteinrike varer</span></div>
          {fisk != null && <div className="tallkort"><b>{fisk}</b><span className="dempet">fiskemiddager i siste ukesmeny</span></div>}
        </div>
      )}
      <p className="dempet liten">Regnet i kroner av mat dere har kjøpt. Claude vurderer hver vare som råvare, bearbeidet eller ultraprosessert.</p>
    </div>
  );
}
