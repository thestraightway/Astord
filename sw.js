// ASTORD service worker: приложение открывается мгновенно и работает без интернета.
// Обновление: новая версия кэшируется в фоне и включается по кнопке «Обновить».
const VERSION = '2026.10.21-3d880b'
const CACHE = 'astord-' + VERSION
const FILES = [
 "./",
 "js/version.js",
 "config.js",
 "css/app.css",
 "icons/apple-touch-icon.png",
 "icons/icon-192.png",
 "icons/icon-512.png",
 "icons/icon-maskable-512.png",
 "index.html",
 "js/app.js",
 "js/core/accounts.js",
 "js/core/cloud.js",
 "js/core/legacy.js",
 "js/core/model.js",
 "js/core/perms.js",
 "js/core/seed.js",
 "js/core/session.js",
 "js/core/solo.js",
 "js/core/store.js",
 "js/core/util.js",
 "js/engine.js",
 "js/main.js",
 "js/ui/dom.js",
 "js/ui/icons.js",
 "js/ui/ui.js",
 "js/views/expenses.js",
 "js/views/kassa.js",
 "js/views/menu.js",
 "js/views/reports.js",
 "js/views/settings.js",
 "js/views/shift.js",
 "js/views/start.js",
 "js/views/stock.js",
 "js/views/tasks.js",
 "js/views/team.js",
 "manifest.json",
 "vendor/pocketbase.es.js",
 "vendor/qrcode.js"
]
const BASE = new URL('./', self.location).pathname

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))))
})
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('astord-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()))
})
self.addEventListener('message', (e) => { if (e.data === 'skip') self.skipWaiting() })
self.addEventListener('fetch', (e) => {
  const req = e.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin || !url.pathname.startsWith(BASE)) return
  if (url.pathname.endsWith('/config.js')) {
    // настройки — сначала из сети (чтобы адрес облака можно было поменять без новой версии)
    e.respondWith(fetch(req).then((r) => { const c = r.clone(); caches.open(CACHE).then((x) => x.put(req, c)); return r }).catch(() => caches.match(req, { ignoreSearch: true })))
    return
  }
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => {
      if (hit) return hit
      if (req.mode === 'navigate') return caches.match(BASE).then((r) => r || caches.match(BASE + 'index.html')).then((r) => r || fetch(req))
      return fetch(req)
    })
  )
})
