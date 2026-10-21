// Шторки (bottom sheet), диалоги, уведомления, тактильный отклик.
import { h, raw, scope, unscope } from './dom.js'
import { icon } from './icons.js'

/* ======================= Тактильный отклик ======================= */
let hapticOn = true
let hapticEl = null
export function setHaptics(v) { hapticOn = v !== false }
export function haptic(kind = 'light') {
  if (!hapticOn) return
  try {
    if (navigator.vibrate) { navigator.vibrate(kind === 'error' ? [30, 40, 30] : kind === 'success' ? [12, 30, 12] : 8); return }
    // iOS 18+: переключатель <input switch> даёт системный отклик
    if (!hapticEl) {
      hapticEl = document.createElement('label')
      hapticEl.setAttribute('aria-hidden', 'true')
      hapticEl.style.cssText = 'position:fixed;left:-100px;top:-100px;width:1px;height:1px;overflow:hidden;opacity:0'
      hapticEl.innerHTML = '<input type="checkbox" switch>'
      document.body.appendChild(hapticEl)
    }
    hapticEl.click()
    if (kind === 'success' || kind === 'error') setTimeout(() => hapticEl.click(), 90)
  } catch (_) {}
}

/* ======================= Уведомления ======================= */
let toastEl, toastT
export function toast(text, opts = {}) {
  if (!toastEl) { toastEl = document.createElement('div'); toastEl.id = 'toast'; document.body.appendChild(toastEl) }
  clearTimeout(toastT)
  const act = opts.action
  toastEl.className = 'toast' + (opts.kind ? ' ' + opts.kind : '')
  toastEl.innerHTML = String(h`<span>${text}</span>${act ? h`<button class="toast-btn">${act.label}</button>` : ''}`)
  if (act) toastEl.querySelector('.toast-btn').onclick = () => { hideToast(); act.fn() }
  requestAnimationFrame(() => toastEl.classList.add('show'))
  toastT = setTimeout(hideToast, opts.ms || (act ? 5000 : 2600))
}
export function hideToast() { if (toastEl) toastEl.classList.remove('show') }

/* ======================= Шторки ======================= */
const stack = []
let seq = 0
const vv = window.visualViewport
function kb() {
  if (!vv) return 0
  return Math.max(0, window.innerHeight - vv.height - vv.offsetTop)
}
if (vv) {
  const upd = () => { document.documentElement.style.setProperty('--kb', kb() + 'px'); document.documentElement.style.setProperty('--vvh', vv.height + 'px') }
  vv.addEventListener('resize', upd); vv.addEventListener('scroll', upd); upd()
}

/**
 * sheet({ title, render(api) → h``, actions: {name(el, api)}, onClose, wide, tall })
 * Возвращает api: { el, body, state, update(), close() }
 */
export function sheet(opts) {
  const id = 'sh' + (++seq)
  const wrap = document.createElement('div')
  wrap.className = 'sheet-wrap'
  wrap.innerHTML = `<div class="sheet-back"></div><div class="sheet${opts.tall ? ' tall' : ''}" role="dialog" aria-modal="true" data-scope="${id}">
    <div class="sheet-grab"><span></span></div><div class="sheet-head"></div><div class="sheet-body"></div></div>`
  document.body.appendChild(wrap)
  const panel = wrap.querySelector('.sheet')
  const head = wrap.querySelector('.sheet-head')
  const body = wrap.querySelector('.sheet-body')
  const api = {
    el: panel, body, state: opts.state || {}, closed: false,
    update() {
      if (api.closed) return
      const top = body.scrollTop
      const t = typeof opts.title === 'function' ? opts.title(api) : opts.title
      const right = opts.head ? opts.head(api) : ''
      head.innerHTML = String(h`<button class="sheet-x" data-a="__close" aria-label="Закрыть">${icon('x')}</button><div class="sheet-title">${t || ''}</div><div class="sheet-right">${right}</div>`)
      body.innerHTML = String(opts.render(api))
      body.scrollTop = top
      opts.after && opts.after(api)
    },
    close(result) {
      if (api.closed) return
      api.closed = true
      panel.style.transition = ''
      wrap.classList.remove('open')
      const i = stack.indexOf(api); if (i >= 0) stack.splice(i, 1)
      setTimeout(() => { wrap.remove(); unscope(id) }, 320)
      if (!stack.length) document.documentElement.classList.remove('sheet-open')
      opts.onClose && opts.onClose(result)
    },
    find(sel) { return panel.querySelector(sel) },
    val(name) { const el = panel.querySelector(`[name="${name}"]`); return el ? (el.type === 'checkbox' ? el.checked : el.value) : undefined },
  }
  const handlers = { __close: () => api.close() }
  for (const k in opts.actions || {}) handlers[k] = (el, e) => opts.actions[k](el, api, e)
  scope(id, handlers)
  wrap.style.zIndex = String(100 + stack.length * 2)
  stack.push(api)
  document.documentElement.classList.add('sheet-open')
  api.update()
  wrap.querySelector('.sheet-back').addEventListener('click', () => { if (!opts.modal) api.close() })
  dragToClose(panel, body, () => { if (!opts.modal) api.close() })
  requestAnimationFrame(() => requestAnimationFrame(() => wrap.classList.add('open')))
  if (opts.focus) setTimeout(() => { const f = panel.querySelector(opts.focus); if (f) f.focus() }, 350)
  return api
}
export function topSheet() { return stack[stack.length - 1] || null }
export function closeAllSheets() { for (const s of stack.slice()) s.close() }

function dragToClose(panel, body, close) {
  let y0 = null, dy = 0, t0 = 0, active = false
  const start = (e) => {
    const t = e.touches ? e.touches[0] : e
    const inHead = e.target.closest('.sheet-grab, .sheet-head')
    if (!inHead && body.scrollTop > 0) return
    if (e.target.closest('input, textarea, select, .no-drag')) return
    y0 = t.clientY; dy = 0; t0 = Date.now(); active = false
  }
  const move = (e) => {
    if (y0 === null) return
    const t = e.touches ? e.touches[0] : e
    dy = t.clientY - y0
    if (!active) {
      if (dy > 6 && (body.scrollTop <= 0 || e.target.closest('.sheet-grab, .sheet-head'))) { active = true; panel.style.transition = 'none' }
      else if (dy < -4) { y0 = null; return }
      else return
    }
    if (e.cancelable) e.preventDefault()
    panel.style.transform = `translateY(${Math.max(0, dy)}px)`
  }
  const end = () => {
    if (y0 === null) return
    y0 = null
    if (!active) return
    panel.style.transition = ''
    const v = dy / Math.max(1, Date.now() - t0)
    if (dy > 110 || v > 0.6) { panel.style.transform = ''; close() }
    else panel.style.transform = ''
    active = false
  }
  panel.addEventListener('touchstart', start, { passive: true })
  panel.addEventListener('touchmove', move, { passive: false })
  panel.addEventListener('touchend', end)
  panel.addEventListener('touchcancel', end)
}

/* ======================= Диалоги ======================= */
function dialog({ title, text, buttons, input }) {
  return new Promise((resolve) => {
    const wrap = document.createElement('div')
    wrap.className = 'dlg-wrap'
    const id = 'dlg' + (++seq)
    wrap.innerHTML = String(h`<div class="dlg" data-scope="${id}" role="alertdialog" aria-modal="true">
      ${title ? h`<div class="dlg-title">${title}</div>` : ''}
      ${text ? h`<div class="dlg-text">${text}</div>` : ''}
      ${input ? h`<input class="dlg-input" type="${input.type || 'text'}" inputmode="${input.mode || ''}" value="${input.value || ''}" placeholder="${input.placeholder || ''}" autocomplete="off">` : ''}
      <div class="dlg-btns ${buttons.length > 2 ? 'col' : ''}">${buttons.map((b, i) => h`<button class="dlg-btn ${b.cls || ''}" data-a="b" data-i2="${i}">${b.label}</button>`)}</div>
    </div>`)
    wrap.style.zIndex = String(200 + seq)
    document.body.appendChild(wrap)
    const inp = wrap.querySelector('.dlg-input')
    const done = (v) => { wrap.classList.remove('open'); setTimeout(() => { wrap.remove(); unscope(id) }, 200); resolve(v) }
    scope(id, { b: (el) => { const b = buttons[+el.dataset.i2]; done(b.value === '__input' ? (inp ? inp.value : '') : b.value) } })
    if (inp) inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); const ok = buttons.find((b) => b.value === '__input'); done(ok ? inp.value : null) } })
    requestAnimationFrame(() => { wrap.classList.add('open'); if (inp) { inp.focus(); inp.select() } })
  })
}
export function confirmDlg(title, text, ok = 'OK', danger = false) {
  return dialog({ title, text, buttons: [{ label: 'Отмена', value: false }, { label: ok, value: true, cls: danger ? 'danger' : 'bold' }] })
}
export function alertDlg(title, text) { return dialog({ title, text, buttons: [{ label: 'Понятно', value: true, cls: 'bold' }] }) }
export function promptDlg(title, text, input = {}, ok = 'Готово') {
  return dialog({ title, text, input, buttons: [{ label: 'Отмена', value: null }, { label: ok, value: '__input', cls: 'bold' }] })
}
export function choiceDlg(title, text, options) {
  return dialog({ title, text, buttons: options.map((o) => ({ label: o.label, value: o.value, cls: o.cls })).concat([{ label: 'Отмена', value: null }]) })
}

/* ======================= Галочка «Готово» ======================= */
export function flashDone(text) {
  const el = document.createElement('div')
  el.className = 'flash'
  el.innerHTML = String(h`<div class="flash-in"><svg viewBox="0 0 52 52"><circle cx="26" cy="26" r="24"/><path d="M15 27l7 7 15-16"/></svg><div>${text || ''}</div></div>`)
  document.body.appendChild(el)
  requestAnimationFrame(() => el.classList.add('show'))
  setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 250) }, 650)
}

export { raw }
