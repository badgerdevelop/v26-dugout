/* 더그아웃 서비스 워커: 앱 파일과 도감을 기기에 보관해 인터넷 없이도 열림.
   도감은 캐시 'data-<버전>' 에 두고, 지금 쓸 버전은 캐시 'dg-meta' 의 '/__cur' 에 적음(바꿔 끼우기는 이 한 줄만 바뀜) */
importScripts('patch.js');
const BUNDLE_VER = '20261219-195622';
const SC = self.registration.scope;
const CORE = ['patch.js', 'shell.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-180.png'];
const FIRST = ['index.html', 'cards.json', 'skills.json', 'ovr_w.json', 'merged.json'];
const DATA_RE = /^(index\.html|cards\.json|skills\.json|ovr_w\.json|merged\.json|img\/s\d{1,4}\.jpg)$/;
const FONT_RE = /^https:\/\/fonts\.(googleapis|gstatic)\.com\//;

async function curVer() {
  const r = await (await caches.open('dg-meta')).match(SC + '__cur');
  return r ? await r.text() : '';
}

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const sc = await caches.open('static-' + BUNDLE_VER);
    await sc.addAll(CORE.map(u => new Request(SC + u, { cache: 'reload' })));
    const cur = await curVer();
    if (!cur || cur < BUNDLE_VER) {                       // 처음이거나, 이 앱에 들어 있는 도감이 더 새것
      const nc = await caches.open('data-' + BUNDLE_VER);
      for (const f of [...FIRST, 'version.json']) {
        const r = await fetch(SC + (f === 'index.html' ? 'index.raw.html' : f), { cache: 'reload' });   // 원본을 보관하고 보여 줄 때 끼움
        if (!r.ok) throw new Error(f + ' ' + r.status);
        await nc.put(SC + f, r);
      }
      await (await caches.open('dg-meta')).put(SC + '__cur', new Response(BUNDLE_VER));
    }
    self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const cur = await curVer();
    for (const k of await caches.keys()) {
      if ((k.startsWith('static-') && k !== 'static-' + BUNDLE_VER) || (k.startsWith('data-') && k !== 'data-' + cur)) await caches.delete(k);
    }
    await self.clients.claim();
  })());
});

const html = async r => new Response(dgPatch(await r.text()), { headers: { 'Content-Type': 'text/html; charset=utf-8' } });

self.addEventListener('fetch', e => {
  const q = e.request;
  if (q.method !== 'GET') return;
  const u = new URL(q.url);
  if (u.origin !== location.origin) {
    if (FONT_RE.test(q.url)) e.respondWith((async () => {          // 글꼴: 있으면 쓰고 뒤에서 새로 받음
      const c = await caches.open('fonts'), h = await c.match(q);
      const n = fetch(q).then(r => { if (r.ok || r.type === 'opaque') c.put(q, r.clone()); return r }).catch(() => h);
      return h || n;
    })());
    return;
  }
  if (!u.href.startsWith(SC)) return;
  const p = u.pathname.slice(new URL(SC).pathname.length);
  if (p === 'version.json') return;
  if (p === '' || p === 'index.html') {
    e.respondWith((async () => {
      const cur = await curVer(), c = cur && await caches.open('data-' + cur), h = c && await c.match(SC + 'index.html');
      if (h) return html(h);
      return html(await fetch(SC + 'index.html'));
    })());
  } else if (DATA_RE.test(p)) {
    e.respondWith((async () => {
      const cur = await curVer(), c = cur && await caches.open('data-' + cur), h = c && await c.match(SC + p);
      if (h) return h;
      const r = await fetch(SC + p);
      if (r.ok && c) c.put(SC + p, r.clone());
      return r;
    })());
  } else {
    e.respondWith(fetch(q).then(r => { if (r.ok) caches.open('static-' + BUNDLE_VER).then(c => c.put(q, r.clone())); return r }).catch(() => caches.match(q, { ignoreSearch: true })));   // 앱 코드는 인터넷이 되면 항상 최신, 안 되면 보관본
  }
});




