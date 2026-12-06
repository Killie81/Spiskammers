import { supabase, rpc, spørClaude } from './supabase.js';

// I bakgrunnen: Claude vurderer varer som ikke er vurdert ennå (prosessering, protein, holdbarhet etter åpning,
// sunnere alternativ). Høyst 80 varer per gang og én gang i timen, så det koster lite.
export async function vurderNyeVarer() {
  const sist = Number(localStorage.getItem('spiskammers.vurdert') || 0);
  if (Date.now() - sist < 36e5) return 0;
  localStorage.setItem('spiskammers.vurdert', String(Date.now()));
  const { data } = await supabase.from('produkt').select('id, navn, kategori').is('vurdert', null).limit(80);
  if (!data?.length) return 0;
  const r = await spørClaude({ modus: 'klassifiser', varer: data });
  const ider = new Set(data.map((v) => v.id));
  const varer = (r.varer || []).filter((v) => ider.has(v.id));
  return varer.length ? rpc('lagre_vurdering', { p_varer: varer }) : 0;
}
