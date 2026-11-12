// Мини-шаблонизатор с автоэкранированием и делегирование событий.
import { esc } from '../core/util.js'

export class Raw { constructor(s) { this.s = s } toString() { return this.s } }
export const raw = (s) => new Raw(String(s ?? ''))
function fmt(v) {
  if (v === null || v === undefined || v === false || v === true) return ''
  if (v instanceof Raw) return v.s
  if (Array.isArray(v)) return v.map(fmt).join('')
  return esc(v)
}
// h`<div>${text}</div>` — значения экранируются; вложенные h`` и raw() вставляются как есть
export function h(strings, ...vals) {
  let out = strings[0]
  for (let i = 0; i < vals.length; i++) out += fmt(vals[i]) + strings[i + 1]
  return new Raw(out)
}
export const when = (c, a, b) => (c ? a : (b ?? ''))

export const $ = (sel, el = document) => el.querySelector(sel)
export const $$ = (sel, el = document) => [...el.querySelectorAll(sel)]

/* ---------- делегирование ----------
 * Кнопки: data-a="имяДействия" (+ любые data-* параметры).
 * Поля: data-i="имяДействия" — срабатывает на input/change.
 * Обработчик ищется в ближайшей «области» (data-scope) — экран или шторка.
 */
const scopes = new Map()
export function scope(id, handlers) { scopes.set(id, handlers); return id }
export function unscope(id) { scopes.delete(id) }
const global = {}
export function globalActions(obj) { Object.assign(global, obj) }

function findHandler(el, name) {
  let n = el
  while (n && n !== document) {
    if (n.dataset && n.dataset.scope) {
      const hs = scopes.get(n.dataset.scope)
      if (hs && hs[name]) return hs[name]
    }
    n = n.parentNode
  }
  return global[name] || null
}

let lastTap = 0
function onClick(e) {
  const el = e.target.closest('[data-a]')
  if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true') return
  const name = el.dataset.a
  const fn = findHandler(el, name)
  if (!fn) return
  e.preventDefault()
  // защита от двойного нажатия по одной и той же кнопке
  const now = Date.now()
  if (el.dataset.once !== undefined) { if (el.dataset.busy) return; el.dataset.busy = '1'; setTimeout(() => delete el.dataset.busy, 700) }
  if (now - lastTap < 40 && el === onClick.last) return
  lastTap = now; onClick.last = el
  try {
    const r = fn(el, e)
    if (r && r.catch) r.catch((err) => window.dispatchEvent(new CustomEvent('astord:error', { detail: err })))
  } catch (err) { window.dispatchEvent(new CustomEvent('astord:error', { detail: err })) }
}
function onInput(e) {
  const el = e.target.closest('[data-i]')
  if (!el) return
  // переключатели и списки присылают и input, и change — обрабатываем один раз
  if (e.type === 'input' && (el.type === 'checkbox' || el.type === 'radio' || el.tagName === 'SELECT')) return
  const fn = findHandler(el, el.dataset.i)
  if (fn) { try { fn(el, e) } catch (err) { console.error(err) } }
}
function onKey(e) {
  if (e.key !== 'Enter') return
  const el = e.target.closest('[data-enter]')
  if (!el) return
  const fn = findHandler(el, el.dataset.enter)
  if (fn) { e.preventDefault(); fn(el, e) }
}

// Долгое нажатие: data-long="действие"
let longT = null, longEl = null, longStart = null
function onDown(e) {
  const el = e.target.closest('[data-long]')
  if (!el) return
  longEl = el; longStart = [e.clientX, e.clientY]
  clearTimeout(longT)
  longT = setTimeout(() => {
    const fn = findHandler(el, el.dataset.long)
    if (fn) { el.dataset.longFired = '1'; fn(el, e) }
  }, 480)
}
function onMove(e) { if (longEl && longStart && (Math.abs(e.clientX - longStart[0]) > 8 || Math.abs(e.clientY - longStart[1]) > 8)) { clearTimeout(longT); longEl = null } }
function onUp() { clearTimeout(longT); longEl = null }
function onClickCapture(e) {
  const el = e.target.closest('[data-long-fired]')
  if (el) { delete el.dataset.longFired; e.stopPropagation(); e.preventDefault() }
}

export function installDelegation() {
  document.addEventListener('click', onClickCapture, true)
  document.addEventListener('click', onClick)
  document.addEventListener('input', onInput)
  document.addEventListener('change', onInput)
  document.addEventListener('keydown', onKey)
  document.addEventListener('pointerdown', onDown, { passive: true })
  document.addEventListener('pointermove', onMove, { passive: true })
  document.addEventListener('pointerup', onUp, { passive: true })
  document.addEventListener('pointercancel', onUp, { passive: true })
  document.addEventListener('contextmenu', (e) => { if (e.target.closest('[data-long]')) e.preventDefault() })
}

// значения полей формы внутри элемента: name → value
export function formValues(root) {
  const out = {}
  for (const el of root.querySelectorAll('[name]')) {
    if (el.type === 'checkbox') out[el.name] = el.checked
    else if (el.type === 'radio') { if (el.checked) out[el.name] = el.value }
    else out[el.name] = el.value
  }
  return out
}
