import { useEffect, useState } from 'react';

// Dato skrevet som tall: «061226» → 6. desember 2026. Godtar også 6.12.26, 6/12, 0612, 06122026 og ÅÅÅÅ-MM-DD.
// Mangler året, velges det nærmeste året som gir en dato fremover i tid.
export function tolkDato(tekst, idag = new Date()) {
  const t = String(tekst || '').trim();
  if (!t) return '';
  let d; let m; let å;
  let r = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (r) { [, å, m, d] = r; }
  else if ((r = t.match(/^(\d{1,2})[./\-\s](\d{1,2})(?:[./\-\s](\d{2}|\d{4}))?$/))) { [, d, m, å] = r; }
  else if ((r = t.match(/^(\d{2})(\d{2})(\d{2}|\d{4})?$/))) { [, d, m, å] = r; }
  else return null;
  d = Number(d); m = Number(m);
  if (å === undefined) {
    å = idag.getFullYear();
    const kandidat = new Date(å, m - 1, d);
    const iDag = new Date(idag.getFullYear(), idag.getMonth(), idag.getDate());
    if (kandidat < iDag) å += 1;
  } else {
    å = Number(å);
    if (å < 100) å += 2000;
  }
  const dato = new Date(å, m - 1, d);
  if (dato.getFullYear() !== å || dato.getMonth() !== m - 1 || dato.getDate() !== d) return null;
  return `${å}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

const vis = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('nb-NO', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' });
const somTall = (iso) => (iso ? `${iso.slice(8, 10)}${iso.slice(5, 7)}${iso.slice(2, 4)}` : '');

// Tekstfelt for dato med tolkning under. verdi/onEndre bruker ÅÅÅÅ-MM-DD (eller '' for ingen dato).
export default function DatoFelt({ verdi, onEndre, etikett = 'Holdbar til', autoFocus }) {
  const [tekst, setTekst] = useState(somTall(verdi));
  useEffect(() => { if (tolkDato(tekst) !== (verdi || '')) setTekst(somTall(verdi)); }, [verdi]); // eslint-disable-line react-hooks/exhaustive-deps
  const tolket = tolkDato(tekst);
  return (
    <label className="datofelt">{etikett}
      <input inputMode="numeric" autoComplete="off" placeholder="DDMMÅÅ, f.eks. 061226" value={tekst} autoFocus={autoFocus}
        onChange={(e) => { setTekst(e.target.value); const iso = tolkDato(e.target.value); if (iso !== null) onEndre(iso); }} />
      <small className={tolket === null ? 'feil' : 'dempet'}>
        {tolket === null ? 'Skjønner ikke datoen – skriv f.eks. 061226' : tolket ? vis(tolket) : 'Ingen dato'}
      </small>
    </label>
  );
}
