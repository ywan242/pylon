// What a notification says, when Pylon on the phone isn't open (src/phone.js, ping): who and what they
// want, and what it's about (src/notice.js). A tap opens that conversation; of several at once (no id), the list.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data.json(); } catch (x) { /* nothing to read in it */ }
  const tag = String(d.id || 'pylon');
  // An iPhone leaves an agent's last one there, whatever its tag: closed first.
  const old = self.registration.getNotifications().then((l) => { for (const n of l) if (n.tag === tag) n.close(); }).catch(() => {});
  e.waitUntil(Promise.all([
    old.then(() => self.registration.showNotification(String(d.name || 'Pylon'), { body: String(d.text || 'Needs you'), tag, icon: '/phone/icon.png', data: { id: String(d.id || '') } })),
    navigator.setAppBadge && d.n ? navigator.setAppBadge(d.n).catch(() => {}) : null,
  ]));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const id = (e.notification.data || {}).id || '';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((l) => {
    if (!l.length) return self.clients.openWindow(id ? `/phone/#go=${encodeURIComponent(id)}` : '/phone/');
    const f = l[0].focus();
    return Promise.all([f, tell(id)]);
  }));
});
// Until the page says it has it: it may be loading itself again just then.
const heard = new Set();
self.addEventListener('message', (e) => { if (e.data && e.data.got) heard.add(e.data.got); });
async function tell(id) {
  const n = `${Date.now()}`;
  for (let i = 0; i < 12 && !heard.has(n); i++) {
    for (const c of (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).slice(0, 1)) c.postMessage({ go: id, n });
    await new Promise((r) => setTimeout(r, 400));
  }
}
