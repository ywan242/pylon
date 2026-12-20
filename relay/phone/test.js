// A test, gone once the phone app is there: what does an iPhone hand on from Safari to an icon on the
// home screen? Opened in Safari it leaves a mark in each place (none is a secret); opened from the icon it
// says which came along, here and to whoever made the test (a kept note on the relay, /v1/s/<id>).
(async () => {
  const $ = (i) => document.getElementById(i), q = new URLSearchParams(location.search), id = q.get('id') || '', w = q.get('w') || '';
  const alone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  const tell = (o) => fetch(`/v1/s/${encodeURIComponent(id)}/m`, { method: 'POST', headers: { 'x-write': w }, body: JSON.stringify(Object.assign({ at: new Date().toISOString() }, o)) }).then((r) => r.ok, () => false);
  const idb = (put) => new Promise((yes) => {
    const r = indexedDB.open('pylon-test', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('s');
    r.onerror = () => yes('');
    r.onsuccess = () => { const s = r.result.transaction('s', 'readwrite').objectStore('s'), x = put ? s.put(put, 'm') : s.get('m'); x.onsuccess = () => yes(x.result || ''); x.onerror = () => yes(''); };
  });
  const mark = /^#([\w-]+?)(\.icon)?$/.exec(location.hash) || [];
  const ua = (/OS (\d+[_\d]*)/.exec(navigator.userAgent) || [])[1] || '', ver = (/Version\/([\d.]+)/.exec(navigator.userAgent) || [])[1] || '';
  if (!alone) {
    if (!mark[1]) { $('h').textContent = 'Part of this link is missing'; tell({ where: 'browser', hash: false }); return; }
    document.cookie = `pylon_test=${mark[1]};path=/phone;max-age=86400;secure;samesite=strict`;
    try { localStorage.setItem('pylon-test', mark[1]); } catch (e) { /* off */ }
    await idb(mark[1]).catch(() => {});
    try { await (await caches.open('pylon-test')).put('/phone/mark', new Response(mark[1])); } catch (e) { /* none */ }
    // The icon's address, said in a manifest made here: the server never sees what's after the #.
    const l = document.createElement('link');
    l.rel = 'manifest';
    l.href = 'data:application/manifest+json,' + encodeURIComponent(JSON.stringify({ name: 'Pylon test', short_name: 'Pylon test', display: 'standalone', start_url: location.href.replace(/(\.icon)?$/, '.icon'), scope: location.origin + '/phone/', icons: [{ src: location.origin + '/phone/icon.png', sizes: '180x180', type: 'image/png' }] }));
    document.head.append(l);
    $('h').textContent = 'Add this to your home screen';
    $('b').innerHTML = '<p>Then open it from there. That’s the whole test.</p><ol><li><i>1</i><b>Tap Share. It may be under the three dots</b></li><li><i>2</i><b>Choose Add to Home Screen, then Add</b></li><li><i>3</i><b>Open Pylon test from your home screen</b></li></ol>';
    tell({ where: 'browser', hash: true, ios: ua, safari: ver });
    return;
  }
  const r = { where: 'icon', ios: ua, safari: ver, search: !!id };
  r.address = !!mark[1]; r.byManifest = !!mark[2];
  r.cookie = /(^|; )pylon_test=/.test(document.cookie);
  try { r.local = !!localStorage.getItem('pylon-test'); } catch (e) { r.local = false; }
  r.idb = !!await idb().catch(() => '');
  try { r.cache = !!await caches.match('/phone/mark'); } catch (e) { r.cache = false; }
  r.push = 'PushManager' in window && 'Notification' in window; r.allowed = 'Notification' in window ? Notification.permission : '';
  r.worker = 'serviceWorker' in navigator;
  const sent = await tell(r), row = (a, b) => `<li><b>${a}</b><span>${b ? 'Yes' : 'No'}</span></li>`;
  $('h').textContent = r.address ? 'The link came along' : 'The link didn’t come along';
  $('b').innerHTML = `<p>${sent ? 'That’s all. You can remove this icon.' : 'Please send Chief a picture of this screen.'}</p><ul>${row('The link', r.address)}${row('From the icon’s own address', r.byManifest)}${row('What Safari kept', r.cookie || r.local || r.idb || r.cache)}${row('Notifications possible', r.push)}</ul>`;
})();
