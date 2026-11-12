// Сессия аккаунта: локальные данные + способ хранения (один / облако) + права + производные данные.
import { Store } from './store.js'
import { E, uid, clone, dayKey } from './util.js'
import { DEFAULT_SETTINGS, PERM_KEYS, defaultTabs, SECTIONS, MODULES, ORDER_DEFAULTS, LOYALTY_DEFAULTS, GUEST_CONSENT_DEFAULTS } from './perms.js'

// Влияние записи на склад и отчёты (одинаково для локального режима и «ожидающих» изменений в облаке)
export function effects(coll, before, after) {
  const eff = { stock: [], sets: [], days: [] }
  if (coll === 'sales') {
    for (const [s, sign] of [[before, -1], [after, 1]]) {
      if (!s || s.deleted) continue
      const u = E.obj(s.use)
      for (const ing in u) {
        const q = E.num(u[ing])
        if (q) eff.stock.push({ ing, d: -q * sign, ts: s.ts, day: s.day, used: q * sign })
      }
      if (s.day) eff.days.push({ day: s.day, c: E.dayContrib(s), sign })
    }
  } else if (coll === 'moves') {
    for (const [m, sign] of [[before, -1], [after, 1]]) {
      if (!m || m.deleted) continue
      if (m.type === 'set') { eff.sets.push({ ing: m.ing, ts: m.ts, qty: E.num(m.qty), sign }); continue }
      const d = E.moveDelta(m)
      for (const ing in d) {
        let used = 0
        if (m.type === 'waste' && ing === m.ing) used = -d[ing]
        if (m.type === 'prep' && ing !== m.ing) used = -d[ing]
        eff.stock.push({ ing, d: d[ing] * sign, ts: m.ts, day: m.day, used: used * sign })
      }
    }
  }
  return eff
}

const SYS_FIELDS = ['collectionId', 'collectionName', 'expand']
export function cleanRec(r) {
  if (!r) return r
  const o = {}
  for (const k in r) if (!SYS_FIELDS.includes(k)) o[k] = r[k]
  return o
}

export class Session {
  constructor(account) {
    this.acc = account
    this.solo = account.mode === 'solo'
    this.store = new Store(account.key)
    this.listeners = new Set()
    this.idx = { stock: new Map(), days: new Map(), costs: new Map(), users: new Map() }
    this.overlay = { stock: new Map(), days: new Map(), orders: new Map() }
    this.sync = { state: this.solo ? 'local' : 'idle', pending: 0, last: 0, error: '' }
  }

  async start(onProgress) {
    await this.store.open()
    await this.store.load()
    this.rebuild(new Set(['stock', 'days', 'costs', 'users', 'customers', 'settings']))
    this.store.on((colls) => this.onStoreChange(colls))
    if (this.solo) {
      const { SoloBackend } = await import('./solo.js')
      this.backend = new SoloBackend(this)
    } else {
      const { CloudBackend } = await import('./cloud.js')
      this.backend = new CloudBackend(this)
    }
    await this.backend.start(onProgress)
    return this
  }

  stop() {
    try { this.backend && this.backend.stop && this.backend.stop() } catch (_) {}
    this.store.close()
    this.listeners.clear()
  }

  /* ---------- события ---------- */
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn) }
  emit(colls) { for (const fn of this.listeners) { try { fn(colls) } catch (e) { console.error(e) } } }
  onStoreChange(colls) {
    this.rebuild(colls)
    this.emit(colls)
  }
  rebuild(colls) {
    if (colls.has('stock')) { const m = new Map(); for (const r of this.store.raw('stock')) m.set(r.ing, r); this.idx.stock = m }
    if (colls.has('days')) { const m = new Map(); for (const r of this.store.raw('days')) m.set(r.day, r); this.idx.days = m }
    if (colls.has('costs')) {
      const m = new Map()
      for (const r of this.store.all('costs')) { if (!m.has(r.product)) m.set(r.product, []); m.get(r.product).push(r) }
      for (const l of m.values()) l.sort((a, b) => a.ts - b.ts)
      this.idx.costs = m
    }
    if (colls.has('users')) { const m = new Map(); for (const r of this.store.raw('users')) m.set(r.id, r); this.idx.users = m }
    if (colls.has('settings')) this._set = null
    if (colls.has('customers')) { const m = new Map(); for (const r of this.store.all('customers')) if (r.no) m.set(Number(r.no), r); this.idx.guestNo = m }
  }
  setSync(patch) { Object.assign(this.sync, patch); this.emit(new Set(['_sync'])) }

  /* ---------- кто я и что можно ---------- */
  get me() {
    if (this.solo) return { id: 'solo', name: this.acc.name || 'Я', role: 'owner', perms: '|' + PERM_KEYS.join('|') + '|', title: 'Владелец', color: this.acc.color, prefs: this.acc.prefs || {} }
    return this.idx.users.get(this.acc.uid) || this.acc.record || { id: this.acc.uid, name: this.acc.name, perms: '', prefs: {} }
  }
  get isOwner() { return this.solo || this.me.role === 'owner' }
  can(p) { if (this.isOwner) return true; return String(this.me.perms || '').includes('|' + p + '|') }
  get settings() {
    if (this._set) return this._set
    const rec = this.store.get('settings', 'shopsettings000')
    const d = (rec && rec.data) || {}
    this._set = Object.assign({}, DEFAULT_SETTINGS, d, {
      modules: Object.assign({}, DEFAULT_SETTINGS.modules, d.modules || {}),
      orders: Object.assign({}, ORDER_DEFAULTS, d.orders || {}),
      loyalty: Object.assign({}, LOYALTY_DEFAULTS, d.loyalty || {}),
      guestConsent: Object.assign({}, GUEST_CONSENT_DEFAULTS, d.guestConsent || {}),
    })
    return this._set
  }
  // включена ли функция: с учётом «только с облаком» и зависимостей (заготовки — только со складом)
  mod(m) {
    if (this.settings.modules[m] === false) return false
    const def = MODULES.find((x) => x.k === m)
    if (def && def.cloud && this.solo) return false
    if (def && def.need && !this.mod(def.need)) return false
    return true
  }
  // оперативное состояние: пауза приёма онлайн-заказов
  get shopState() { const r = this.store.get('settings', 'shopstate000000'); return (r && r.data) || {} }
  // финансовые показатели: нужен модуль и право
  get fin() { return this.can('finance') && this.mod('costs') }
  get prefs() { return Object.assign({ theme: 'auto', haptic: true, sound: false, tile: 'm', start: '' }, this.me.prefs || {}) }
  async setPrefs(patch) {
    const prefs = Object.assign({}, this.me.prefs || {}, patch)
    if (this.solo) {
      this.acc.prefs = prefs
      const { Accounts } = await import('./accounts.js')
      Accounts.update(this.acc.key, { prefs })
      this.emit(new Set(['users']))
    } else await this.update('users', this.me.id, { prefs })
  }
  sections() { return SECTIONS.filter((x) => x.ok(this)) }
  tabs() {
    const ok = new Set(this.sections().map((x) => x.id))
    let t = (this.prefs.tabs || []).filter((x) => ok.has(x) && x !== 'settings')
    if (!t.length) t = defaultTabs(this)
    return t.slice(0, 4)
  }
  userName(id) {
    if (!id) return '—'
    if (id === 'solo') return this.me.name
    const u = this.idx.users.get(id)
    return u ? u.name : 'Сотрудник'
  }
  user(id) { return id === 'solo' ? this.me : this.idx.users.get(id) || null }

  /* ---------- запись ---------- */
  async create(coll, rec) {
    const r = Object.assign({ deleted: false }, rec)
    if (!r.id) r.id = uid()
    await this.store.put(coll, r)
    await this.backend.wrote(coll, null, r, null)
    return r
  }
  async update(coll, id, patch, knownBefore) {
    let before = this.store.get(coll, id) || knownBefore
    if (!before) {
      const list = await this.store.allFromDB(coll)
      before = list.find((x) => x.id === id)
    }
    if (!before) throw new Error('Запись не найдена')
    const after = Object.assign({}, before, patch)
    await this.store.put(coll, after)
    await this.backend.wrote(coll, before, after, patch)
    return after
  }
  remove(coll, id, rec) { return this.update(coll, id, { deleted: true }, rec) }

  /* ---------- склад ---------- */
  stockRec(ing) {
    const base = this.idx.stock.get(ing)
    let qty = base ? E.num(base.qty) : 0, anchor = base ? E.num(base.anchor) : 0
    const ov = this.overlay.stock.get(ing)
    if (ov) {
      for (const x of ov) {
        if (x.set) { if (x.ts >= anchor) { qty = x.qty; anchor = x.ts } }
        else if (x.ts > anchor) qty = E.rq(qty + x.d)
      }
    }
    let used = base ? E.obj(base.used) : {}
    if (ov && ov.some((x) => x.used)) {
      used = clone(used)
      const t = dayKey()
      const st = { used }
      for (const x of ov) if (x.used) E.usedAdd(st, x.day, x.used, t)
      used = st.used
    }
    return { qty, anchor, used }
  }
  stock(ing) { return this.stockRec(ing).qty }
  perDay(ing, n = 7) { return E.usedPerDay(this.stockRec(ing), dayKey(), n) }

  /* ---------- отчёты ---------- */
  day(key) {
    const base = this.idx.days.get(key)
    const ov = this.overlay.days.get(key)
    if (!ov) return base ? base.data : null
    const d = clone(base ? base.data : E.emptyDay())
    E.dayAdd(d, ov, 1)
    return d
  }
  dayKeys() {
    const set = new Set(this.idx.days.keys())
    for (const k of this.overlay.days.keys()) set.add(k)
    return [...set].sort()
  }

  /* ---------- себестоимость ---------- */
  costAt(p, k, ts = Date.now()) {
    const list = this.idx.costs.get(p)
    if (!list || !list.length) return 0
    let rec = list[0]
    for (const r of list) { if (r.ts <= ts) rec = r; else break }
    return E.num((rec.c || {})[k])
  }
  costRec(p) { const l = this.idx.costs.get(p); return l && l.length ? l[l.length - 1] : null }

  /* ---------- онлайн-заказы ---------- */
  // заказ с учётом ещё не отправленной выдачи (чек по заказу ждёт отправки — заказ уже «выдан»)
  order(id) {
    const o = this.store.get('orders', id)
    if (!o) return null
    const ov = this.overlay.orders.get(id)
    return ov ? Object.assign({}, o, ov) : o
  }
  orders() {
    const ov = this.overlay.orders
    const list = this.store.all('orders')
    return ov.size ? list.map((o) => (ov.has(o.id) ? Object.assign({}, o, ov.get(o.id)) : o)) : list
  }
  guestByNo(no) { return (this.idx.guestNo || new Map()).get(Number(no)) || null }
  guest(id) { return this.store.get('customers', id) }

  /* ---------- «ожидающие» изменения (облако) ---------- */
  rebuildOverlay(ops) {
    const st = new Map(), dd = new Map(), oo = new Map()
    for (const op of ops) {
      if (op.coll === 'sales' && op.data && op.data.ord && !op.data.deleted && op.kind === 'create') oo.set(op.data.ord, { status: 'done', sale: op.id, pay: op.data.pay || '' })
      const eff = op.eff
      if (!eff) continue
      for (const x of eff.stock) { if (!st.has(x.ing)) st.set(x.ing, []); st.get(x.ing).push(x) }
      for (const x of eff.sets) {
        if (x.sign < 0) continue
        if (!st.has(x.ing)) st.set(x.ing, [])
        st.get(x.ing).push({ set: true, ts: x.ts, qty: x.qty })
      }
      for (const x of eff.days) { if (!dd.has(x.day)) dd.set(x.day, {}); E.dayAdd(dd.get(x.day), x.c, x.sign) }
    }
    this.overlay = { stock: st, days: dd, orders: oo }
  }
}
