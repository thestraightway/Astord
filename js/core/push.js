// Push-уведомления на этом устройстве (Web Push). Общее для приложения кофейни и страницы гостя.
// Приходят, даже когда приложение закрыто. На iPhone — только у приложения, добавленного на экран «Домой» (iOS 16.4+).
import { isIOS, isStandalone } from './util.js'

export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

export function pushStatus() {
  if (isIOS() && !isStandalone()) return { ok: false, why: 'install' }   // на iPhone сначала «На экран Домой»
  if (!pushSupported()) return { ok: false, why: 'unsupported' }
  if (Notification.permission === 'denied') return { ok: false, why: 'denied' }
  return { ok: true, perm: Notification.permission }
}

function keyBytes(b64) {
  const s = b64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64.length + 3) % 4)
  const raw = atob(s)
  const out = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}
const same = (a, b) => { if (!a || !b) return false; const x = new Uint8Array(a), y = new Uint8Array(b); if (x.length !== y.length) return false; for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false; return true }

async function reg() {
  const r = await navigator.serviceWorker.getRegistration()
  if (r) return r
  return navigator.serviceWorker.ready
}
export async function currentSub() {
  if (!pushSupported()) return null
  try { const r = await reg(); return r ? await r.pushManager.getSubscription() : null } catch (_) { return null }
}

// Включить (вызывать по нажатию кнопки — иначе браузер не покажет запрос разрешения).
// api: { key(): Promise<string>, save(subJSON): Promise }
export async function enablePush(api) {
  const st = pushStatus()
  if (!st.ok) throw Object.assign(new Error(st.why), { why: st.why })
  const perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission()
  if (perm !== 'granted') throw Object.assign(new Error('denied'), { why: perm === 'denied' ? 'denied' : 'dismissed' })
  const key = keyBytes(await api.key())
  const r = await reg()
  let sub = await r.pushManager.getSubscription()
  if (sub && !same(sub.options && sub.options.applicationServerKey, key)) { try { await sub.unsubscribe() } catch (_) {} sub = null }
  if (!sub) sub = await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })
  await api.save(sub.toJSON())
  return sub
}
export async function disablePush(api) {
  const sub = await currentSub()
  if (!sub) return
  try { await api.drop(sub.endpoint) } catch (_) {}
  try { await sub.unsubscribe() } catch (_) {}
}
// при запуске: если подписка есть — напомнить серверу о ней (адрес мог смениться)
export async function refreshPush(api) {
  const sub = await currentSub()
  if (!sub || Notification.permission !== 'granted') return false
  try { await api.save(sub.toJSON()); return true } catch (_) { return false }
}
export function pushWhyText(why) {
  return {
    install: 'На iPhone уведомления работают только у приложения на экране «Домой»: в Safari нажмите «Поделиться» → «На экран „Домой“», откройте приложение оттуда и включите уведомления.',
    unsupported: 'Этот браузер не умеет получать уведомления. Откройте в Chrome (Android) или установите на экран «Домой» (iPhone, iOS 16.4+).',
    denied: 'Уведомления запрещены в настройках. iPhone: Настройки → Уведомления → это приложение. Android: значок замка в адресной строке → Уведомления → Разрешить.',
    dismissed: 'Разрешение не дано. Нажмите ещё раз и выберите «Разрешить».',
  }[why] || 'Не получилось включить уведомления.'
}
// значок с числом на иконке приложения (iOS 16.4+, Chrome)
export function setBadge(n) {
  try { if (navigator.setAppBadge) { if (n > 0) navigator.setAppBadge(n); else navigator.clearAppBadge() } } catch (_) {}
}
