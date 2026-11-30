// Prissammenligning mellom butikkene husstanden bruker (priser fra Kassalapp, per kjede).

export const KJEDER = {
  kiwi: { navn: 'Kiwi', bonus: 'trumf' },
  meny: { navn: 'Meny', bonus: 'trumf' },
  spar: { navn: 'Spar', bonus: 'trumf' },
  eurospar: { navn: 'Eurospar', bonus: 'trumf' },
  joker: { navn: 'Joker', bonus: 'trumf' },
  narbutikken: { navn: 'Nærbutikken', bonus: 'trumf' },
  rema_1000: { navn: 'Rema 1000' },
  coop_extra: { navn: 'Extra', bonus: 'coop' },
  coop_prix: { navn: 'Coop Prix', bonus: 'coop' },
  coop_obs: { navn: 'Obs', bonus: 'coop' },
  coop_mega: { navn: 'Coop Mega', bonus: 'coop' },
  coop_marked: { navn: 'Coop Marked', bonus: 'coop' },
  bunnpris: { navn: 'Bunnpris' },
};
export const kjedeNavn = (k) => KJEDER[k]?.navn || k;

// Trippel-Trumf-torsdager (3 % Trumf). Kjente datoer; flere legges inn når Trumf melder dem.
const TRIPPEL_TRUMF = ['2026-12-03'];

// Bonus i prosent hos en kjede, gitt husstandens innstillinger og handledagen.
export function bonusProsent(kjede, husstand, dato) {
  const type = KJEDER[kjede]?.bonus;
  if (type === 'trumf') {
    const grunn = Number(husstand?.trumf_prosent ?? 1);
    return TRIPPEL_TRUMF.includes(dato) ? grunn + 2 : grunn;
  }
  if (type === 'coop') return Number(husstand?.coop_prosent ?? 0);
  return 0;
}
export const erTrippelTrumf = (dato) => TRIPPEL_TRUMF.includes(dato);

// Pris for en vare hos en kjede. Kassalapp har én felles Coop-pris («coop») for Extra, Prix, Obs osv.
export function prisHos(v, k) {
  const p = v.priser?.[k]?.pris ?? (k.startsWith('coop_') ? v.priser?.coop?.pris : undefined);
  return typeof p === 'number' ? p : null;
}

const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };

// Sum per kjede for listen. Mangler en pris hos en kjede, brukes medianen fra de andre kjedene, så summene kan sammenlignes.
export function sammenlign(varer, kjeder, husstand, dato) {
  const medPris = varer.filter((v) => v.priser && Object.keys(v.priser).length);
  const rader = kjeder.map((k) => {
    let sum = 0; let funnet = 0; let anslått = 0;
    for (const v of medPris) {
      const p = prisHos(v, k);
      if (p != null) { sum += p * (v.antall || 1); funnet++; }
      else {
        const m = median(kjeder.map((x) => prisHos(v, x)).filter((x) => x != null));
        if (m != null) { sum += m * (v.antall || 1); anslått++; }
      }
    }
    const bonus = bonusProsent(k, husstand, dato);
    return { kjede: k, sum, bonus, netto: sum * (1 - bonus / 100), funnet, anslått, dekning: medPris.length ? funnet / medPris.length : 0 };
  });
  // Kjeder med priser på minst 60 % av varene rangeres først; ellers blir summen for usikker.
  return rader.sort((a, b) => (b.dekning >= 0.6) - (a.dekning >= 0.6) || a.netto - b.netto);
}

// Er varen minst 20 % billigere i en annen av butikkene (etter bonus)?
export function billigereAnnetSted(v, valgt, kjeder, husstand, dato, grense = 0.2) {
  const pris = prisHos(v, valgt);
  if (pris == null) return null;
  const netto = (k, p) => p * (1 - bonusProsent(k, husstand, dato) / 100);
  const her = netto(valgt, pris);
  let best = null;
  for (const k of kjeder) {
    const p = prisHos(v, k);
    if (k === valgt || p == null) continue;
    const n = netto(k, p);
    if (n <= her * (1 - grense) && (!best || n < best.netto)) best = { kjede: k, pris: p, netto: n, prosent: Math.round((1 - n / her) * 100) };
  }
  return best;
}
