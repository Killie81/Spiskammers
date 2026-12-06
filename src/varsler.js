import { supabase, spørClaude } from './supabase.js';

// Varsler på telefonen (Web Push). På iPhone virker det bare når appen er lagt til på Hjem-skjermen.
export const støttes = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
export const erIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
export const erInstallert = () => window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;

export function registrer() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
}

const tilBytes = (b64) => {
  const s = atob((b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
};

export async function aktivtAbonnement() {
  if (!støttes()) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return reg ? reg.pushManager.getSubscription() : null;
}

export async function slåPå(husstandId) {
  if (!støttes()) throw new Error(erIos() && !erInstallert() ? 'Legg appen til på Hjem-skjermen først' : 'Denne nettleseren støtter ikke varsler');
  const svar = await Notification.requestPermission();
  if (svar !== 'granted') throw new Error('Varsler er ikke tillatt. Slå dem på i innstillingene for nettleseren/appen.');
  const reg = await navigator.serviceWorker.register('/sw.js');
  await navigator.serviceWorker.ready;
  const { nøkkel } = await spørClaude({ modus: 'vapid' });
  const abo = (await reg.pushManager.getSubscription())
    || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: tilBytes(nøkkel) });
  const json = abo.toJSON();
  const { error } = await supabase.from('push_abonnement').upsert(
    { husstand_id: husstandId, endpoint: json.endpoint, abonnement: json, enhet: navigator.userAgent.slice(0, 120) },
    { onConflict: 'endpoint' },
  );
  if (error) throw new Error(error.message);
  return abo;
}

export async function slåAv() {
  const abo = await aktivtAbonnement();
  if (!abo) return;
  await supabase.from('push_abonnement').delete().eq('endpoint', abo.endpoint);
  await abo.unsubscribe();
}
