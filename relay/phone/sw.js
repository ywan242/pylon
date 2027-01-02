// What a notification says, when Pylon on the phone isn't open (src/phone.js, ping): who and what they
// want, and what it's about (src/notice.js). A tap opens that conversation; of several at once (no id), the list.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data.json(); } catch (x) { /* nothing to read in it */ }
  // py: which of this phone's Pylons says it. The same agent may be on two of them.
  const py = String(d.py || ''), tag = (py ? `${py}:` : '') + String(d.id || 'pylon');
  // An iPhone leaves an agent's last one there, whatever its tag: closed first.
  const old = self.registration.getNotifications().then((l) => { for (const n of l) if (n.tag === tag) n.close(); }).catch(() => {});
  e.waitUntil(Promise.all([
    old.then(() => self.registration.showNotification(String(d.name || 'Pylon'), { body: String(d.text || 'Needs you'), tag, icon: '/phone/icon.png', data: { id: String(d.id || ''), py } })),
    navigator.setAppBadge && d.n ? count(py, d.n).then((n) => navigator.setAppBadge(n)).catch(() => {}) : null,
  ]));
});
// What needs them in each Pylon: the number on the icon is all of it. The page counts in the same place (badge in phone/app.js).
const count = (py, n) => new Promise((yes) => {
  const r = indexedDB.open('pylon-badge', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('n');
  r.onerror = () => yes(n);
  r.onsuccess = () => { const d = r.result, t = d.transaction('n', 'readwrite'), s = t.objectStore('n'); s.put(n, py); const all = s.getAll(); t.oncomplete = () => { d.close(); yes(all.result.reduce((a, b) => a + b, 0)); }; t.onabort = () => yes(n); };
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const { id = '', py = '' } = e.notification.data || {};
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((l) => {
    if (!l.length) return self.clients.openWindow(id || py ? `/phone/#go=${encodeURIComponent(id)}${py ? `.${encodeURIComponent(py)}` : ''}` : '/phone/');
    const f = l[0].focus();
    return Promise.all([f, tell(id, py)]);
  }));
});
// Until the page says it has it: it may be loading itself again just then.
const heard = new Set();
self.addEventListener('message', (e) => { if (e.data && e.data.got) heard.add(e.data.got); });
async function tell(id, py) {
  const n = `${Date.now()}`;
  for (let i = 0; i < 12 && !heard.has(n); i++) {
    for (const c of (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).slice(0, 1)) c.postMessage({ go: id, py, n });
    await new Promise((r) => setTimeout(r, 400));
  }
}
