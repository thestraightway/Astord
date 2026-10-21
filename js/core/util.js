// Общие помощники: id, форматирование, даты, хэши.
export const E = globalThis.Engine

const ID_ABC = 'abcdefghijklmnopqrstuvwxyz0123456789'
export function uid(len = 15) {
  const b = crypto.getRandomValues(new Uint8Array(len))
  let s = ''
  for (let i = 0; i < len; i++) s += ID_ABC[b[i] % 36]
  return s
}
const CODE_ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export function inviteCode() {
  const b = crypto.getRandomValues(new Uint8Array(8))
  let s = ''
  for (let i = 0; i < 8; i++) s += CODE_ABC[b[i] % CODE_ABC.length]
  return s
}

export function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
}
export const num = (v) => { const n = parseFloat(String(v ?? '').replace(/\s/g, '').replace(',', '.')); return isFinite(n) ? n : 0 }
export const r2 = (n) => Math.round(n * 100) / 100
export const r3 = (n) => Math.round(n * 1000) / 1000
const nf0 = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 })
const nf2 = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 })
export const rub = (n) => nf0.format(Math.round(n || 0)) + ' ₽'
export const rub2 = (n) => nf2.format(r2(n || 0)) + ' ₽'
export const fnum = (n) => nf2.format(r3(n || 0))
export const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0)
export function signPct(cur, prev) {
  if (!prev) return cur ? '+100%' : '0%'
  const p = Math.round(((cur - prev) / prev) * 100)
  return (p > 0 ? '+' : '') + p + '%'
}
export function plural(n, one, few, many) {
  const a = Math.abs(n) % 100, b = a % 10
  if (a > 10 && a < 20) return many
  if (b > 1 && b < 5) return few
  if (b === 1) return one
  return many
}

// Единицы: показываем кг/л вместо больших г/мл
export function fqty(q, unit) {
  q = q || 0
  if (unit === 'г' && Math.abs(q) >= 1000) return fnum(q / 1000) + ' кг'
  if (unit === 'мл' && Math.abs(q) >= 1000) return fnum(q / 1000) + ' л'
  return fnum(q) + ' ' + (unit || '')
}

/* ---------- Даты (локальное время устройства) ---------- */
export const dayKey = (ts = Date.now()) => E.dayKey(ts)
export const shiftDay = (key, n) => E.shiftDay(key, n)
export function dayStart(key) { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d).getTime() }
export function dayEnd(key) { return dayStart(shiftDay(key, 1)) - 1 }
export const today = () => dayKey()
const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря']
const MONTHS_N = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь']
export const WD = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб']
export function fdate(keyOrTs, withYear) {
  const d = typeof keyOrTs === 'string' ? new Date(dayStart(keyOrTs)) : new Date(keyOrTs)
  const y = withYear || d.getFullYear() !== new Date().getFullYear() ? ' ' + d.getFullYear() : ''
  return d.getDate() + ' ' + MONTHS[d.getMonth()] + y
}
export const monthName = (m) => MONTHS_N[m]
export function ftime(ts) { const d = new Date(ts); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') }
export function fdt(ts) {
  const k = dayKey(ts), t = today()
  if (k === t) return 'сегодня, ' + ftime(ts)
  if (k === shiftDay(t, -1)) return 'вчера, ' + ftime(ts)
  return fdate(k) + ', ' + ftime(ts)
}
export function ago(ts) {
  const s = Math.round((Date.now() - ts) / 1000)
  if (s < 45) return 'только что'
  if (s < 3600) return Math.round(s / 60) + ' мин назад'
  if (s < 86400) return Math.round(s / 3600) + ' ч назад'
  return fdate(ts)
}
export function dur(ms) {
  const m = Math.max(0, Math.round(ms / 60000)), h = Math.floor(m / 60)
  return h ? h + ' ч ' + (m % 60) + ' мин' : m + ' мин'
}
export function toLocalInput(ts) { const d = new Date(ts); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16) }
export function fromLocalInput(v) { const t = new Date(v).getTime(); return isFinite(t) ? t : Date.now() }

/* ---------- Прочее ---------- */
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
export function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms) } }
export function clone(o) { return o == null ? o : JSON.parse(JSON.stringify(o)) }
export function by(key, dir = 1) { return (a, b) => (a[key] > b[key] ? dir : a[key] < b[key] ? -dir : 0) }
export async function sha256(s) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('')
}
export function translit(s) {
  const m = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya' }
  return String(s || '').toLowerCase().split('').map((c) => (m[c] ?? c)).join('').replace(/[^a-z0-9_.-]+/g, '').slice(0, 24)
}
export const COLORS = ['#7a4e2d', '#b4442f', '#4f7a3a', '#2f6f8f', '#8a5aa8', '#c17f1a', '#3b7d74', '#a8577a', '#5b6b2e', '#6c5a4a']
export function colorFor(s) { let h = 0; for (const c of String(s || '')) h = (h * 31 + c.charCodeAt(0)) >>> 0; return COLORS[h % COLORS.length] }
export function initials(name) { const p = String(name || '?').trim().split(/\s+/); return ((p[0] || '?')[0] + (p[1] ? p[1][0] : '')).toUpperCase() }

export function download(name, text, type = 'application/json') {
  const b = new Blob([text], { type })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(b); a.download = name
  document.body.appendChild(a); a.click()
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove() }, 1500)
}
export async function shareText(title, text) {
  if (navigator.share) { try { await navigator.share({ title, text }); return true } catch (e) { if (e && e.name === 'AbortError') return true } }
  try { await navigator.clipboard.writeText(text); return 'copied' } catch (_) { return false }
}

/* ---------- Устройство ---------- */
export const isStandalone = () => (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true
export const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
