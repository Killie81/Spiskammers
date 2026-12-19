import { useEffect, useState, useCallback, useRef } from 'react';
import { supabase, konfigurert, rpc } from './supabase.js';
import Login from './sider/Login.jsx';
import Uttak from './sider/Uttak.jsx';
import Inn from './sider/Inn.jsx';
import Lager from './sider/Lager.jsx';
import Handleliste from './sider/Handleliste.jsx';
import Mer from './sider/Mer.jsx';
import Kokebok from './sider/Kokebok.jsx';
import Ikon from './deler/Ikon.jsx';
import { vurderNyeVarer } from './vurdering.js';
import { VERSJON } from './versjon.js';

const FANER = [
  ['uttak', 'Ta ut', 'ut'],
  ['inn', 'Legg inn', 'inn'],
  ['handle', 'Handle', 'kurv'],
  ['kokebok', 'Kokebok', 'bok'],
  ['lager', 'Lager', 'lager'],
  ['mer', 'Mer', 'mer'],
];

export default function App() {
  const [økt, setØkt] = useState(undefined);
  const [husstand, setHusstand] = useState(null);
  // Et trykk på et varsel åpner appen med ?fane=handle o.l.
  const [fane, setFane] = useState(() => {
    const f = new URLSearchParams(window.location.search).get('fane');
    if (f) window.history.replaceState(null, '', window.location.pathname);
    return FANER.some(([id]) => id === f) ? f : 'uttak';
  });
  const [lagerSted, setLagerSted] = useState('alle');
  const [innModus, setInnModus] = useState('vare');
  // gåTil('lager', 'fryser') åpner Lager filtrert; gåTil('inn', 'kvittering') åpner kvitteringsfanen.
  const gåTil = useCallback((f, valg) => {
    if (f === 'lager') setLagerSted(valg || 'alle');
    if (f === 'inn') setInnModus(valg || 'vare');
    setFane(f); window.scrollTo(0, 0);
  }, []);
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return undefined;
    const påMelding = (e) => { if (FANER.some(([id]) => id === e.data?.fane)) gåTil(e.data.fane); };
    navigator.serviceWorker.addEventListener('message', påMelding);
    return () => navigator.serviceWorker.removeEventListener('message', påMelding);
  }, [gåTil]);
  const [melding, setMelding] = useState(null);
  const timer = useRef(null);

  useEffect(() => {
    if (!konfigurert) return;
    supabase.auth.getSession().then(({ data }) => setØkt(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setØkt(s));
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!økt) { setHusstand(null); return; }
    (async () => {
      const id = await rpc('opprett_husstand', { p_navn: 'Hjemme' });
      const { data } = await supabase.from('husstand').select('*').eq('id', id).single();
      setHusstand(data);
      setTimeout(() => vurderNyeVarer().catch(() => {}), 4000);
    })().catch((e) => vis(`Kunne ikke hente husstand: ${e.message}`));
  }, [økt]);

  // Melding nederst, eventuelt med Angre.
  const vis = useCallback((tekst, angre) => {
    clearTimeout(timer.current);
    setMelding({ tekst, angre });
    timer.current = setTimeout(() => setMelding(null), angre ? 8000 : 4000);
  }, []);

  if (!konfigurert) {
    return <main className="sentrert"><h1>Spiskammers</h1><p>Appen mangler kobling til Supabase. Se docs/OPPSETT.md.</p></main>;
  }
  if (økt === undefined) return <main className="sentrert"><span className="spinn" /></main>;
  if (!økt) return <Login />;
  if (!husstand) return <main className="sentrert"><span className="spinn" /></main>;

  const felles = { husstand, setHusstand, vis, gåTil };

  return (
    <div className="app">
      <header className="topp">
        <span className="merke"><span className="merke-ikon"><Ikon navn="boks" størrelse={18} /></span>Spiskammers</span>
        <nav className="faner" aria-label="Hovedmeny">
          {FANER.map(([id, navn, ikon]) => (
            <button key={id} type="button" className={fane === id ? 'på' : ''} aria-current={fane === id ? 'page' : undefined} onClick={() => gåTil(id)}>
              <Ikon navn={ikon} størrelse={20} /><span>{navn}</span>
            </button>
          ))}
        </nav>
      </header>
      <main className="innhold">
        <div className="versjon" aria-label={`Versjon ${VERSJON}`}>v{VERSJON}</div>
        {fane === 'uttak' && <Uttak {...felles} />}
        {fane === 'inn' && <Inn key={innModus} startModus={innModus} {...felles} />}
        {fane === 'handle' && <Handleliste {...felles} />}
        {fane === 'kokebok' && <Kokebok {...felles} />}
        {fane === 'lager' && <Lager key={lagerSted} startSted={lagerSted} {...felles} />}
        {fane === 'mer' && <Mer {...felles} />}
      </main>
      {melding && (
        <div className="melding" role="status">
          <span>{melding.tekst}</span>
          {melding.angre && (
            <button type="button" onClick={async () => {
              setMelding(null);
              try { await melding.angre(); vis('Angret'); } catch (e) { vis(`Kunne ikke angre: ${e.message}`); }
            }}>Angre</button>
          )}
        </div>
      )}
    </div>
  );
}
