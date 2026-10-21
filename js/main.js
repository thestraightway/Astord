// Точка входа: запуск приложения и обновления (service worker).
import { App } from './app.js'
import { toast } from './ui/ui.js'

// Android/Chrome: запомнить предложение установить приложение
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); window.__installPrompt = e })

const boot = document.getElementById('boot')
App.boot().catch((e) => { console.error(e); toast('Ошибка запуска: ' + (e.message || e), { kind: 'err', ms: 8000 }) })
  .finally(() => { if (boot) boot.remove() })

// ---------- Обновления ----------
// Новая версия скачивается в фоне. Применяем её сами, когда это безопасно (чек пуст, ничего не открыто),
// или по кнопке «Обновить».
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  let waiting = null
  let reloading = false
  let wantReload = false
  // перезагружаемся только когда сами попросили новую версию (а не при первой установке)
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!wantReload || reloading) return; reloading = true; location.reload() })
  const apply = (w) => { wantReload = true; w.postMessage('skip') }
  const safeNow = () => {
    const S = App.S
    const st = App.state.kassa
    const cartEmpty = !st || !st.cart || !st.cart.length
    return !document.querySelector('.sheet-wrap') && cartEmpty && (!S || !S.store.outbox.length || navigator.onLine)
  }
  const offer = (w) => {
    waiting = w
    if (document.visibilityState === 'hidden') return
    toast('Доступна новая версия приложения', { ms: 10000, action: { label: 'Обновить', fn: () => apply(w) } })
  }
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
    if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting)
    reg.addEventListener('updatefound', () => {
      const w = reg.installing
      if (!w) return
      w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w) })
    })
    let lastCheck = Date.now()
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return
      if (waiting && safeNow()) { apply(waiting); return }
      if (Date.now() - lastCheck > 20 * 60000) { lastCheck = Date.now(); reg.update().catch(() => {}) }
    })
    setInterval(() => { if (document.visibilityState === 'visible') reg.update().catch(() => {}) }, 60 * 60000)
  }).catch((e) => console.warn('SW', e))
}
