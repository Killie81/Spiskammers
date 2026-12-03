import { dagerIgjen, holdbarTekst, erFersk } from '../format.js';

export function Restbar({ andel }) {
  return (
    <span className="restbar" aria-label={`${Math.round(andel * 100)} prosent igjen`}>
      <span style={{ width: `${Math.round(andel * 100)}%` }} />
    </span>
  );
}

// «vare» gitt: datoen fargelegges bare for ferskvarer. «liste»: ikke-ferske vises ikke i det hele tatt.
export function Holdbar({ dato, type, vare, liste }) {
  if (liste && !dato) return null;
  if (vare && !erFersk(vare)) {
    if (liste || !dato) return null;
    return <span className="frist frist-ingen">{holdbarTekst(dato)}</span>;
  }
  const d = dagerIgjen(dato);
  const nivå = d == null ? 'ingen' : d <= 2 ? 'varsel' : d <= 5 ? 'snart' : 'ok';
  return <span className={`frist frist-${nivå}`}>{holdbarTekst(dato)}{type === 'anslag' && dato ? ' ≈' : ''}</span>;
}
