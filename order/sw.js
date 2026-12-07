// Service worker страницы гостя: открывается мгновенно, меню видно без интернета, уведомления о заказе.
const VERSION = '2026.12.07-menu1'
const CACHE = 'astord-guest-' + VERSION
const FILES = [
 "./",
 "guest.js",
 "index.html",
 "manifest.json",
 "order.css",
 "../config.js",
 "../js/version.js",
 "../js/engine.js",
 "../css/app.css",
 "../vendor/pocketbase.es.js",
 "../vendor/qrcode.js",
 "../js/ui/dom.js",
 "../js/ui/ui.js",
 "../js/ui/icons.js",
 "../js/ui/qr.js",
 "../js/core/util.js",
 "../js/core/seed.js",
 "../js/core/push.js",
 "../js/core/sound.js",
 "../icons/icon-192.png",
 "../icons/apple-touch-icon.png",
 "../icons/badge-96.png"
]
const SCOPE = new URL('./', self.location).pathname
const ROOT = new URL('../', self.location).pathname

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()))
})
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('astord-guest-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()))
})
self.addEventListener('fetch', (e) => {
  const req = e.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin || !url.pathname.startsWith(ROOT) || url.pathname.startsWith(ROOT + 'api/')) return
  if (url.pathname.endsWith('/config.js')) {
    e.respondWith(fetch(req).then((r) => { const c = r.clone(); caches.open(CACHE).then((x) => x.put(req, c)); return r }).catch(() => caches.match(req, { ignoreSearch: true })))
    return
  }
  e.respondWith(caches.match(req, { ignoreSearch: true }).then((hit) => {
    if (hit) return hit
    if (req.mode === 'navigate' && url.pathname.startsWith(SCOPE)) return caches.match(SCOPE).then((r) => r || fetch(req))
    return fetch(req)
  }))
})

self.addEventListener('push', (e) => {
  let d = {}
  try { d = e.data ? e.data.json() : {} } catch (_) { d = { b: e.data ? e.data.text() : '' } }
  e.waitUntil(self.registration.showNotification(d.t || 'Ваш заказ', {
    body: d.b || '', tag: d.tag || undefined, renotify: !!d.tag, icon: '../icons/icon-192.png', badge: '../icons/badge-96.png',
    data: { u: d.u || '', id: d.id || '' }, vibrate: [200, 100, 200], timestamp: Date.now(),
  }))
})
self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const d = e.notification.data || {}
  const target = new URL(d.u || './', self.registration.scope).href
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) {
      if (new URL(c.url).pathname.startsWith(SCOPE)) { c.postMessage({ type: 'open', id: d.id }); return c.focus() }
    }
    return self.clients.openWindow(target)
  }))
})
