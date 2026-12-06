// Spiskammers service worker: bare varsler, ingen mellomlagring av appen.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { tekst: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.tittel || 'Spiskammers', {
    body: d.tekst || '',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    tag: d.fane || 'spiskammers',
    data: { fane: d.fane || '' },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = `/?fane=${encodeURIComponent(e.notification.data?.fane || '')}`;
  e.waitUntil((async () => {
    const vinduer = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const v of vinduer) {
      if ('focus' in v) { await v.focus(); v.postMessage({ fane: e.notification.data?.fane }); return; }
    }
    await self.clients.openWindow(url);
  })());
});
