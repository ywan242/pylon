// What a notification says, when Pylon on the phone isn't open (src/phone.js, ping): the agent and what it
// wants, never what it's about. A tap opens that conversation.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data.json(); } catch (x) { /* nothing to read in it */ }
  e.waitUntil(Promise.all([
    self.registration.showNotification(String(d.name || 'Pylon'), { body: String(d.text || 'Needs you'), tag: String(d.id || 'pylon'), icon: '/phone/icon.png', data: { id: String(d.id || '') } }),
    navigator.setAppBadge && d.n ? navigator.setAppBadge(d.n).catch(() => {}) : null,
  ]));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const id = (e.notification.data || {}).id || '';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((l) => {
    if (!l.length) return self.clients.openWindow(`/phone/#go=${encodeURIComponent(id)}`);
    l[0].postMessage({ go: id });
    return l[0].focus();
  }));
});
