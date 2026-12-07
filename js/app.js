import { updateCatalog } from './core/seed.js'
// Каркас приложения: сессия, навигация, шапка, нижнее меню, блокировка, смена пользователя.
import { h, raw, scope, $, installDelegation, globalActions } from './ui/dom.js'
import { icon } from './ui/icons.js'
import { toast, sheet, haptic, setHaptics, confirmDlg, closeAllSheets, alertDlg } from './ui/ui.js'
import { Session } from './core/session.js'
import { Accounts } from './core/accounts.js'
import { SECTIONS } from './core/perms.js'
import { initials, colorFor, ago, plural } from './core/util.js'
import { humanError } from './core/cloud.js'
import { Start } from './views/start.js'

import kassa from './views/kassa.js'
import shift from './views/shift.js'
import reports from './views/reports.js'
import stock from './views/stock.js'
import menu from './views/menu.js'
import tasks from './views/tasks.js'
import expenses from './views/expenses.js'
import team from './views/team.js'
import settings from './views/settings.js'
import orders from './views/orders.js'
import guests from './views/guests.js'
import { chime, unlockAudio } from './core/sound.js'
import { setBadge, refreshPush } from './core/push.js'

const VIEWS = { kassa, orders, shift, reports, stock, menu, tasks, guests, expenses, team, settings }

export const App = {
  S: null,
  cur: null,
  state: {},
  dirty: new Set(),
  hiddenAt: 0,

  async boot() {
    installDelegation()
    this.applyTheme('auto')
    window.addEventListener('astord:error', (e) => { console.error(e.detail); toast(humanError(e.detail), { kind: 'err' }); haptic('error') })
    window.addEventListener('unhandledrejection', (e) => { if (e.reason && e.reason.astord) return; console.error(e.reason) })
    document.addEventListener('visibilitychange', () => this.onVisibility())
    globalActions({
      tab: (el) => this.go(el.dataset.id),
      more: () => this.go('more'),
      me: () => this.meSheet(),
      syncInfo: () => this.syncSheet(),
      goto: (el) => this.go(el.dataset.id),
    })
    try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist() } catch (_) {}
    unlockAudio()
    // нажали на уведомление, а приложение уже открыто — переходим к заказам
    if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', (e) => { const d = e.data || {}; if (d.type === 'open' && this.S) this.go(d.view || 'orders') })
    setInterval(() => this.tick(), 10000)

    const hash = location.hash || ''
    if (hash === '#orders' || hash === '#settings') { this.startView = hash.slice(1); history.replaceState(null, '', location.pathname + location.search) }
    if (hash.startsWith('#join=')) {
      const v = decodeURIComponent(hash.slice(6))
      history.replaceState(null, '', location.pathname + location.search)
      const [server, code] = v.split('~')
      return Start.show('join', { server, code })
    }
    const acc = Accounts.active() || Accounts.list()[0]
    if (!acc) return Start.show('welcome')
    if (acc.pin) return Start.show('lock', { acc })
    return this.open(acc)
  },

  /* ---------------- сессия ---------------- */
  async open(acc, opts = {}) {
    if (this.S) this.close()
    Accounts.setActive(acc.key)
    const S = new Session(acc)
    this.S = S
    let progress = null
    try {
      await S.start((i, n) => {
        if (!progress) progress = Start.progress('Загружаем данные…')
        progress.set(n ? i / n : 0)
      })
    } catch (e) {
      if (progress) progress.done()
      this.S = null
      if (e && e.astord === 'revoked') return this.revoked(S)
      console.error(e)
      return Start.show('error', { acc, msg: humanError(e) })
    }
    if (progress) progress.done()
    S.on((colls) => this.onChange(colls))
    if (opts.afterOpen) await opts.afterOpen(S)
    if (S.solo) await updateCatalog(S)
    this.shell()
    this.seenOrders = new Set(S.store.raw('orders').map((o) => o.id))
    const start = opts.go || this.startView || S.prefs.start || S.tabs()[0] || 'menu'
    this.startView = null
    this.go(start)
    this.lastActive = Date.now()
    this.updateBadge()
    // push-подписка этого устройства: напомнить серверу (адрес подписки мог смениться)
    if (!S.solo && S.can('orders')) {
      import('./views/settings.js').then((m) => { const p = m.devicePrefs(S); if (p.push) refreshPush(m.pushApi(S, ['orders', 'cancel'].filter((k) => p[k]))) }).catch(() => {})
    }
    return S
  },
  close() {
    if (!this.S) return
    closeAllSheets()
    this.S.stop()
    this.S = null
    this.state = {}
    this.cur = null
    $('#views').innerHTML = ''
  },
  async revoked(S) {
    const msg = S.revokedMsg || 'Доступ к облаку закрыт.'
    this.close()
    try { await S.store.destroy() } catch (_) {}
    Accounts.remove(S.acc.key)
    await alertDlg('Доступ закрыт', msg + ' Данные с этого устройства удалены.')
    const next = Accounts.list()[0]
    if (next) this.open(next); else Start.show('welcome')
  },

  /* ---------------- каркас ---------------- */
  shell() {
    Start.hide()
    document.body.classList.add('in-app')
    const S = this.S
    this.applyTheme(S.prefs.theme)
    setHaptics(S.prefs.haptic)
    document.documentElement.dataset.tile = S.prefs.tile || 'm'
    $('#views').innerHTML = ''
    this.renderNav()
    this.renderHeader()
  },
  renderNav() {
    const S = this.S
    const tabs = S.tabs()
    const cur = this.cur
    const moreOn = cur && !tabs.includes(cur)
    $('#tabbar').innerHTML = String(h`<div class="tabbar-in">
      ${tabs.map((id) => { const x = SECTIONS.find((s) => s.id === id); return h`<button class="tb ${cur === id ? 'on' : ''}" data-a="tab" data-id="${id}">${icon(x.icon)}<span>${x.t}</span>${this.badge(id)}</button>` })}
      <button class="tb ${moreOn ? 'on' : ''}" data-a="more">${icon('grid')}<span>Ещё</span>${this.badge('more')}</button>
    </div>`)
  },
  badge(id) {
    const S = this.S
    if (id === 'tasks' && S.mod('tasks')) {
      const n = tasksLeft(S)
      return n ? h`<i class="tb-badge">${n}</i>` : ''
    }
    if (id === 'orders' || (id === 'more' && !S.tabs().includes('orders'))) {
      const n = this.newOrderCount()
      return n && SECTIONS.find((x) => x.id === 'orders').ok(S) ? h`<i class="tb-badge">${n}</i>` : ''
    }
    return ''
  },
  newOrderCount() { const S = this.S; return S && !S.solo && S.mod('orders') && S.can('orders') ? S.orders().filter((o) => o.status === 'new').length : 0 },
  updateBadge() { setBadge(this.newOrderCount()) },
  // Новые онлайн-заказы: звук, вибрация, всплывающее сообщение
  checkNewOrders() {
    const S = this.S
    if (!S || S.solo || !S.mod('orders') || !S.can('orders')) return
    const fresh = []
    for (const o of S.store.raw('orders')) {
      if (this.seenOrders.has(o.id)) continue
      this.seenOrders.add(o.id)
      if (o.status === 'new' && Date.now() - o.ts < 30 * 60000) fresh.push(o)
    }
    if (!fresh.length) return
    const p = this.devicePrefs()
    if (p.sound && document.visibilityState === 'visible') chime('order', 0.6)
    try { if (navigator.vibrate) navigator.vibrate([180, 90, 180, 90, 180]) } catch (_) {}
    const o = fresh[fresh.length - 1]
    if (this.cur !== 'orders') toast('Новый заказ № ' + o.num + (o.name ? ' · ' + o.name : '') + (fresh.length > 1 ? ' (+' + (fresh.length - 1) + ')' : ''), { ms: 7000, action: { label: 'Открыть', fn: () => this.go('orders') } })
  },
  devicePrefs() { try { return Object.assign({ sound: true, repeat: true }, JSON.parse(localStorage.getItem('astord.push.' + this.S.acc.key) || '{}')) } catch (_) { return { sound: true, repeat: true } } },
  // раз в 10 с: обновить таймеры на экране заказов, повторить сигнал, если новый заказ так и не приняли
  tick() {
    const S = this.S
    if (!S || document.visibilityState !== 'visible') return
    this.ticks = (this.ticks || 0) + 1
    const v = VIEWS[this.cur]
    if (v && v.tick && this.ticks % Math.round(v.tick / 10000) === 0 && !document.querySelector('.sheet-wrap')) this.render(this.cur)
    if (this.ticks % 2 === 0 && this.newOrderCount()) { const p = this.devicePrefs(); if (p.sound && p.repeat) chime('soft', 0.35) }
  },
  renderHeader() {
    const S = this.S
    if (!S) return
    const v = VIEWS[this.cur]
    const title = this.cur === 'more' ? 'Ещё' : (v && v.title) || ''
    const me = S.me
    $('#hdr').innerHTML = String(h`<div class="hdr-in">
      <div class="hdr-title">${typeof title === 'function' ? title(S) : title}</div>
      <div class="hdr-right" data-scope="v-${this.cur}">
        ${v && v.head ? v.head(S, this.vstate(this.cur)) : ''}
        ${this.syncPill()}
        <button class="ava sm" data-a="me" style="background:${me.color || colorFor(me.name)}" aria-label="Профиль">${initials(me.name)}</button>
      </div></div>`)
  },
  syncPill() {
    const S = this.S
    if (S.solo) return ''
    const st = S.sync
    const map = {
      ok: ['ok', st.pending ? 'sync' : 'cloud', st.pending ? String(st.pending) : ''],
      idle: ['ok', 'cloud', st.pending ? String(st.pending) : ''],
      syncing: ['busy', 'sync', ''],
      offline: ['off', 'cloudoff', st.pending ? String(st.pending) : ''],
      error: ['err', 'warn', st.pending ? String(st.pending) : ''],
      auth: ['err', 'lock', ''],
    }
    const [cls, ic, txt] = map[st.state] || map.idle
    return h`<button class="sync ${cls}" data-a="syncInfo" aria-label="Синхронизация">${icon(ic)}${txt ? h`<b>${txt}</b>` : ''}</button>`
  },
  vstate(id) { return this.state[id] || (this.state[id] = {}) },

  go(id) {
    const S = this.S
    if (!S) return
    if (id !== 'more' && !VIEWS[id]) id = 'menu'
    const sec = SECTIONS.find((x) => x.id === id)
    if (sec && !sec.ok(S)) id = S.tabs()[0] || 'menu'
    const prev = this.cur
    this.cur = id
    const box = $('#views')
    let el = box.querySelector(`[data-view="${id}"]`)
    if (!el) {
      el = document.createElement('section')
      el.className = 'view'
      el.dataset.view = id
      el.dataset.scope = 'v-' + id
      box.appendChild(el)
      this.bindScope(id)
      this.dirty.add(id)
    }
    for (const x of box.children) x.classList.toggle('on', x === el)
    if (prev === id) el.scrollTo({ top: 0, behavior: 'smooth' })
    if (this.dirty.has(id)) this.render(id)
    else { const v = VIEWS[id]; if (v && v.shown) v.shown(this.S, this.vstate(id), el) }
    this.renderNav()
    this.renderHeader()
    this.updateBars()
  },
  bindScope(id) {
    if (id === 'more') { scope('v-more', {}); return }
    const v = VIEWS[id]
    const handlers = {}
    for (const k in v.actions || {}) handlers[k] = (el, e) => v.actions[k](el, this.S, this.vstate(id), e)
    scope('v-' + id, handlers)
  },
  render(id = this.cur) {
    const S = this.S
    if (!S) return
    const el = $('#views').querySelector(`[data-view="${id}"]`)
    if (!el) return
    this.dirty.delete(id)
    const top = el.scrollTop
    if (id === 'more') el.innerHTML = String(this.moreView())
    else {
      const v = VIEWS[id]
      el.innerHTML = String(v.render(S, this.vstate(id)))
      if (v.after) v.after(S, this.vstate(id), el)
    }
    el.scrollTop = top
  },
  // перерисовать текущий экран (из обработчиков действий)
  refresh() { if (this.cur) { this.render(this.cur); this.renderHeader(); this.updateBars() } },

  onChange(colls) {
    if (!this.S) return
    if (colls.has('_revoked')) return this.revoked(this.S)
    if (colls.has('_auth')) this.authSheet()
    if (colls.has('_reject')) { const r = this.S.lastReject; if (r) { toast('Не сохранено: ' + r.msg, { kind: 'err', ms: 5000 }); haptic('error') } }
    if (colls.has('_sync') && colls.size === 1) { this.renderHeader(); return }
    if (colls.has('users') || colls.has('settings')) {
      this.applyTheme(this.S.prefs.theme); setHaptics(this.S.prefs.haptic)
      document.documentElement.dataset.tile = this.S.prefs.tile || 'm'
      this.renderNav()
    }
    for (const id of [...Object.keys(VIEWS), 'more']) {
      const v = VIEWS[id]
      const deps = id === 'more' ? ['users', 'settings'] : v.deps || []
      if (deps === '*' || deps.some((d) => colls.has(d)) || colls.has('users') || colls.has('settings')) this.dirty.add(id)
    }
    if (this.dirty.has(this.cur)) {
      cancelAnimationFrame(this.raf)
      this.raf = requestAnimationFrame(() => { this.render(this.cur); this.renderHeader(); this.updateBars() })
    } else this.renderHeader()
    if (colls.has('tasks') || colls.has('orders')) this.renderNav()
    if (colls.has('orders')) { this.checkNewOrders(); this.updateBadge() }
    for (const fn of this.watchers || []) fn(colls)
  },
  // шторки, которым нужно обновляться при изменении данных
  watch(fn) { (this.watchers = this.watchers || new Set()).add(fn); return () => this.watchers.delete(fn) },

  updateBars() {
    const v = VIEWS[this.cur]
    const bar = $('#cartbar')
    if (v && v.bar) { const html = v.bar(this.S, this.vstate(this.cur)); bar.innerHTML = String(html || ''); bar.dataset.scope = 'v-' + this.cur; bar.classList.toggle('on', !!html && String(html).length > 0) }
    else { bar.innerHTML = ''; bar.classList.remove('on') }
  },

  moreView() {
    const S = this.S
    const tabs = S.tabs()
    const list = S.sections().filter((x) => !tabs.includes(x.id))
    return h`<div class="pad">
      <div class="list">${list.map((x) => h`<button class="row nav" data-a="goto" data-id="${x.id}"><span class="row-ic">${icon(x.icon)}</span><span class="main"><span class="t">${x.t}</span></span>${icon('right', 'chev')}</button>`)}</div>
      <p class="hint">Нижнее меню можно настроить: Настройки → Нижнее меню.</p>
    </div>`
  },

  /* ---------------- тема ---------------- */
  applyTheme(t) {
    const root = document.documentElement
    if (t === 'dark' || t === 'light') root.dataset.theme = t; else delete root.dataset.theme
    const dark = t === 'dark' || (t !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches)
    const meta = document.querySelector('meta[name="theme-color"]')
    if (meta) meta.content = dark ? '#17120f' : '#f6eee4'
  },

  /* ---------------- блокировка ---------------- */
  onVisibility() {
    if (document.visibilityState === 'hidden') { this.hiddenAt = Date.now(); return }
    const S = this.S
    if (!S) return
    const acc = Accounts.get(S.acc.key)
    const after = (acc && acc.lockAfter != null ? acc.lockAfter : 5) * 60000
    if (acc && acc.pin && this.hiddenAt && Date.now() - this.hiddenAt > after) this.lock()
  },
  lock() {
    const acc = this.S ? Accounts.get(this.S.acc.key) : Accounts.active()
    closeAllSheets()
    Start.show('lock', { acc, keepSession: !!this.S })
  },

  /* ---------------- профиль и аккаунты ---------------- */
  meSheet() {
    const S = this.S
    const me = S.me
    const others = Accounts.list().filter((a) => a.key !== S.acc.key)
    const acc = Accounts.get(S.acc.key) || {}
    sheet({
      title: 'Профиль',
      render: () => h`
        <div class="me-card">
          <div class="ava lg" style="background:${me.color || colorFor(me.name)}">${initials(me.name)}</div>
          <div><div class="me-name">${me.name}</div><div class="sub">${S.solo ? 'Работаете одни на этом устройстве' : (me.title || '') + (me.username ? ' · ' + me.username : '')}</div>
          <div class="sub">${S.solo ? '' : S.settings.name}</div></div>
        </div>
        <div class="list">
          <button class="row nav" data-a="settings">${icon('gear')}<span class="main"><span class="t">Настройки</span></span>${icon('right', 'chev')}</button>
          ${acc.pin ? h`<button class="row nav" data-a="lock">${icon('lock')}<span class="main"><span class="t">Заблокировать</span></span>${icon('right', 'chev')}</button>` : ''}
        </div>
        ${others.length ? h`<div class="list-title">Другие аккаунты на устройстве</div><div class="list">${others.map((a) => h`<button class="row nav" data-a="switch" data-key="${a.key}"><span class="ava sm" style="background:${a.color || colorFor(a.name)}">${initials(a.name)}</span><span class="main"><span class="t">${a.name}</span><span class="s">${a.mode === 'solo' ? 'Без облака' : a.shop || a.server}</span></span>${icon('right', 'chev')}</button>`)}</div>` : ''}
        <div class="list">
          <button class="row nav" data-a="add">${icon('plus')}<span class="main"><span class="t">Добавить аккаунт</span><span class="s">Например, общий планшет для нескольких бариста</span></span>${icon('right', 'chev')}</button>
        </div>`,
      actions: {
        settings: (el, sh) => { sh.close(); this.go('settings') },
        lock: (el, sh) => { sh.close(); this.lock() },
        switch: async (el, sh) => {
          sh.close()
          const a = Accounts.get(el.dataset.key)
          if (!a) return
          if (a.pin) { this.close(); Start.show('lock', { acc: a }) } else this.open(a)
        },
        add: (el, sh) => { sh.close(); this.close(); Start.show('welcome', { adding: true }) },
      },
    })
  },

  syncSheet() {
    const S = this.S
    const off = App.watch((c) => { if (c.has('_sync') || c.has('stock')) sh.update() })
    const sh = sheet({
      title: 'Синхронизация',
      onClose: off,
      render: () => {
        const st = S.sync
        const label = { ok: 'Всё сохранено в облаке', idle: 'Подключено', syncing: 'Синхронизация…', offline: 'Нет интернета', error: 'Ошибка связи', auth: 'Нужно войти заново' }[st.state] || st.state
        const rejects = S.store.getMeta('rejects', [])
        return h`
          <div class="sync-big ${st.state}">${icon(st.state === 'offline' ? 'cloudoff' : st.state === 'error' || st.state === 'auth' ? 'warn' : 'cloud')}<div><b>${label}</b>
          <div class="sub">${st.pending ? `Ждут отправки: ${st.pending} ${plural(st.pending, 'изменение', 'изменения', 'изменений')}` : 'Очередь пуста'}${st.last ? ' · обновлено ' + ago(st.last) : ''}</div>
          ${st.error ? h`<div class="sub err">${st.error}</div>` : ''}</div></div>
          <p class="hint">Без интернета можно работать как обычно: всё сохраняется на телефоне и само уйдёт в облако, когда появится связь.</p>
          <div class="btns"><button class="btn" data-a="now" data-once>${icon('sync')} Синхронизировать</button>
          ${st.state === 'auth' ? h`<button class="btn sec" data-a="relogin">Войти</button>` : ''}</div>
          ${rejects.length ? h`<div class="list-title">Не сохранено сервером</div><div class="list">${rejects.slice(0, 10).map((r) => h`<div class="row"><span class="main"><span class="t">${r.msg}</span><span class="s">${ago(r.ts)} · ${r.coll}</span></span></div>`)}</div>` : ''}
          <div class="list-title">Облако</div>
          <div class="list"><div class="row"><span class="main"><span class="t">${S.acc.server}</span><span class="s">${S.settings.name}</span></span></div></div>`
      },
      actions: {
        now: async () => { await S.backend.sync('manual'); sh.update() },
        relogin: () => { sh.close(); this.authSheet() },
      },
    })
  },

  authSheet() {
    if (this._authOpen) return
    const S = this.S
    this._authOpen = true
    sheet({
      title: 'Войдите снова',
      modal: false,
      onClose: () => { this._authOpen = false },
      render: () => h`<p class="hint">Пароль изменился или сессия истекла. Ваши несохранённые изменения не потеряются — они уйдут в облако после входа.</p>
        <div class="field"><label>Логин</label><input value="${S.me.username || S.acc.username || ''}" disabled></div>
        <div class="field"><label>Пароль</label><input name="p" type="password" autocomplete="current-password" data-enter="go"></div>
        <button class="btn big full" data-a="go" data-once>Войти</button>`,
      focus: '[name=p]',
      actions: {
        go: async (el, sh) => {
          try { await S.backend.relogin(sh.val('p')); sh.close(); toast('Готово') } catch (e) { toast(humanError(e), { kind: 'err' }) }
        },
      },
    })
  },

  async logout(wipe) {
    const S = this.S
    const ok = await confirmDlg('Выйти из аккаунта?', wipe ? 'Данные этого аккаунта будут удалены с устройства.' : '', 'Выйти', true)
    if (!ok) return
    if (!S.solo && S.store.outbox.length) {
      const sure = await confirmDlg('Есть неотправленные изменения', `${S.store.outbox.length} шт. ещё не ушли в облако. Если выйти сейчас, они пропадут.`, 'Всё равно выйти', true)
      if (!sure) return
    }
    this.close()
    try { await S.store.destroy() } catch (_) {}
    Accounts.remove(S.acc.key)
    const next = Accounts.list()[0]
    if (next) { if (next.pin) Start.show('lock', { acc: next }); else this.open(next) } else Start.show('welcome')
  },
}

function tasksLeft(S) {
  const t = new Date()
  const key = t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0')
  let n = 0
  for (const x of S.store.all('tasks')) {
    if (x.who && x.who !== S.me.id) continue
    if (x.kind === 'once') { if (!x.done && (!x.due || x.due <= key)) n++ }
  }
  return n
}

window.App = App
export { raw }
