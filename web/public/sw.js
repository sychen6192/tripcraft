// 沒有網路也打得開。app 和分享頁共用這一支：先問網路，問不到（或太慢）就給上次看到的。
// 行程資料存在瀏覽器裡，這裡只要顧好頁面本身；/api 一律不碰。
const NAME = 'tripcraft-1', WAIT = 4000;
self.addEventListener('install', e => {
  // 首頁和它用到的檔案先存起來，裝好那一刻就能離線
  const home = self.registration.scope;
  e.waitUntil((async () => {
    self.skipWaiting(); if (/\/t\/$/.test(home)) return;
    const c = await caches.open(NAME), r = await fetch(home, { cache: 'no-store' }); if (!r.ok) return; const html = await r.clone().text(); await c.put(home, r);
    await Promise.all([...html.matchAll(/(?:src|href)="(\.\/[^"]+)"/g)].map(m => c.add(new URL(m[1], home).href).catch(() => {})));
  })());
});
self.addEventListener('activate', e => e.waitUntil((async () => { for (const k of await caches.keys()) if (k !== NAME) await caches.delete(k); await self.clients.claim(); })()));

const slow = ms => new Promise((_, no) => setTimeout(() => no(new Error('slow')), ms));
async function page(req, key) {
  const c = await caches.open(NAME), net = fetch(req).then(r => { if (r.ok) c.put(key, r.clone()); return r; }), old = await c.match(key);
  if (!old) return net;
  net.catch(() => {}); try { const r = await Promise.race([net, slow(WAIT)]); return r.status >= 500 ? old : r; } catch { return old; }
}
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || (u.origin !== location.origin && !/^(unpkg\.com|cdn\.jsdelivr\.net)$/.test(u.host)) || u.pathname.includes('/api/')) return;
  // 只顧首頁和分享頁。隱私權、條款那些照常連，存進來會蓋掉首頁
  if (e.request.mode === 'navigate') { const home = self.registration.scope; if (/\/t\/[^/]+$/.test(u.pathname)) e.respondWith(page(e.request, u.origin + u.pathname)); else if (u.origin + u.pathname === home) e.respondWith(page(e.request, home)); return; }
  // 檔名帶雜湊、或網址帶版本號的不會變，有就直接用
  if (/\/assets\/|@\d/.test(u.pathname)) e.respondWith((async () => { const c = await caches.open(NAME), hit = await c.match(e.request); if (hit) return hit; const r = await fetch(e.request); if (r.ok || r.type === 'opaque') c.put(e.request, r.clone()); return r; })());
});
