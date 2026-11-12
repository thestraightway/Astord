// ASTORD service worker: приложение открывается мгновенно и работает без интернета.
// Обновление: новая версия кэшируется в фоне и включается по кнопке «Обновить».
const VERSION = '2026.11.12-bcea87'
const CACHE = 'astord-' + VERSION
const FILES = [
 "./",
 "js/version.js",
 "config.js",
 "css/app.css",
 "icons/apple-touch-icon.png",
 "icons/badge-96.png",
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
 "js/core/push.js",
 "js/core/seed.js",
 "js/core/session.js",
 "js/core/solo.js",
 "js/core/sound.js",
 "js/core/store.js",
 "js/core/util.js",
 "js/engine.js",
 "js/main.js",
 "js/ui/dom.js",
 "js/ui/icons.js",
 "js/ui/qr.js",
 "js/ui/ui.js",
 "js/views/expenses.js",
 "js/views/guests.js",
 "js/views/kassa.js",
 "js/views/menu.js",
 "js/views/orders.js",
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
  if (url.pathname.startsWith(BASE + 'order/')) return // страница гостя — у неё свой service worker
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

// ---------- Push-уведомления: приходят, даже когда приложение закрыто ----------
self.addEventListener('push', (e) => {
  let d = {}
  try { d = e.data ? e.data.json() : {} } catch (_) { d = { b: e.data ? e.data.text() : '' } }
  const title = d.t || 'ASTORD'
  const opts = {
    body: d.b || '', tag: d.tag || undefined, renotify: !!d.tag, icon: 'icons/icon-192.png', badge: 'icons/badge-96.png',
    data: { u: d.u || '', v: d.v || '', id: d.id || '' }, vibrate: [200, 100, 200], requireInteraction: d.v === 'orders', timestamp: Date.now(),
  }
  e.waitUntil(self.registration.showNotification(title, opts).then(() => {
    if (d.v === 'orders' && self.navigator.setAppBadge) return self.registration.getNotifications().then((l) => self.navigator.setAppBadge(l.length)).catch(() => {})
  }))
})
self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  const d = e.notification.data || {}
  const target = new URL(d.u || './', self.registration.scope).href
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) {
      const u = new URL(c.url)
      if (u.pathname.startsWith(BASE) && !u.pathname.startsWith(BASE + 'order/')) {
        c.postMessage({ type: 'open', view: d.v || 'orders', id: d.id })
        return c.focus()
      }
    }
    return self.clients.openWindow(target)
  }))
})
