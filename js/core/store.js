// Локальное хранилище аккаунта: IndexedDB + быстрый слой в памяти + события изменений.
// Работает одинаково в режиме «один» и «облако».

export const COLLS = ['settings', 'users', 'products', 'costs', 'ingredients', 'stock', 'sales', 'days', 'moves',
  'expenses', 'shifts', 'tasks', 'invites', 'audit', 'orders', 'customers']
// Большие коллекции держим в памяти только за последние N дней (остальное — в IndexedDB)
const WINDOW_DAYS = { sales: 40, moves: 120, shifts: 120, audit: 45, orders: 40 }
const TS_INDEXED = ['sales', 'moves', 'expenses', 'shifts', 'audit', 'orders']
const DB_VERSION = 2 // 2 — онлайн-заказы и гости

function req(r) { return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error) }) }
function done(tx) { return new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error || new Error('abort')) }) }

export function openDB(name) {
  return new Promise((res, rej) => {
    const r = indexedDB.open(name, DB_VERSION)
    r.onupgradeneeded = () => {
      // создаём только то, чего ещё нет — старые данные при обновлении сохраняются
      const db = r.result
      for (const c of COLLS) {
        if (db.objectStoreNames.contains(c)) continue
        const s = db.createObjectStore(c, { keyPath: 'id' })
        if (TS_INDEXED.includes(c)) s.createIndex('ts', 'ts')
        if (c === 'moves') s.createIndex('ing', 'ing')
      }
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'k' })
      if (!db.objectStoreNames.contains('outbox')) db.createObjectStore('outbox', { keyPath: 'oid' })
    }
    r.onsuccess = () => res(r.result)
    r.onerror = () => rej(r.error)
    r.onblocked = () => rej(new Error('База данных занята другой вкладкой'))
  })
}

export class Store {
  constructor(key) {
    this.key = key
    this.mem = {}
    this.cache = {}
    this.meta = {}
    this.outbox = []
    this.listeners = new Set()
    this.pending = new Set()
    this.loadedFrom = {}
    for (const c of COLLS) this.mem[c] = new Map()
  }
  get dbName() { return 'astord-' + this.key }

  async open() { this.db = await openDB(this.dbName); return this }

  async load() {
    const now = Date.now()
    const tx = this.db.transaction([...COLLS, 'meta', 'outbox'], 'readonly')
    const jobs = COLLS.map(async (c) => {
      const st = tx.objectStore(c)
      let list
      if (WINDOW_DAYS[c]) {
        const from = now - WINDOW_DAYS[c] * 86400000
        this.loadedFrom[c] = from
        list = await req(st.index('ts').getAll(IDBKeyRange.lowerBound(from)))
      } else list = await req(st.getAll())
      const m = this.mem[c]
      for (const r of list) m.set(r.id, r)
    })
    jobs.push(req(tx.objectStore('meta').getAll()).then((l) => { for (const x of l) this.meta[x.k] = x.v }))
    jobs.push(req(tx.objectStore('outbox').getAll()).then((l) => { this.outbox = l.sort((a, b) => a.seq - b.seq) }))
    await Promise.all(jobs)
    return this
  }

  /* ---------- чтение ---------- */
  // все записи без удалённых (кэшируется до изменения)
  all(c) {
    let a = this.cache[c]
    if (!a) {
      a = []
      for (const r of this.mem[c].values()) if (!r.deleted) a.push(r)
      this.cache[c] = a
    }
    return a
  }
  raw(c) { return [...this.mem[c].values()] }
  get(c, id) { return this.mem[c].get(id) || null }
  has(c, id) { return this.mem[c].has(id) }

  // записи по времени из IndexedDB (включая те, что не загружены в память)
  async range(c, from, to) {
    if (this.loadedFrom[c] !== undefined && from >= this.loadedFrom[c]) {
      return this.raw(c).filter((r) => r.ts >= from && r.ts <= to)
    }
    const tx = this.db.transaction(c, 'readonly')
    const list = await req(tx.objectStore(c).index('ts').getAll(IDBKeyRange.bound(from, to)))
    // в памяти могут быть более свежие версии
    return list.map((r) => this.mem[c].get(r.id) || r)
  }
  async allFromDB(c) {
    const tx = this.db.transaction(c, 'readonly')
    const list = await req(tx.objectStore(c).getAll())
    return list.map((r) => this.mem[c].get(r.id) || r)
  }
  async byIndex(c, index, value) {
    const tx = this.db.transaction(c, 'readonly')
    const list = await req(tx.objectStore(c).index(index).getAll(value))
    return list.map((r) => this.mem[c].get(r.id) || r)
  }
  async count(c) { const tx = this.db.transaction(c, 'readonly'); return req(tx.objectStore(c).count()) }

  /* ---------- запись ---------- */
  async put(c, recs, opts = {}) {
    if (!Array.isArray(recs)) recs = [recs]
    if (!recs.length) return
    const tx = this.db.transaction(c, 'readwrite')
    const st = tx.objectStore(c)
    for (const r of recs) { this.mem[c].set(r.id, r); st.put(r) }
    delete this.cache[c]
    if (!opts.silent) this.changed(c)
    await done(tx)
  }
  async del(c, ids, opts = {}) {
    if (!Array.isArray(ids)) ids = [ids]
    if (!ids.length) return
    const tx = this.db.transaction(c, 'readwrite')
    const st = tx.objectStore(c)
    for (const id of ids) { this.mem[c].delete(id); st.delete(id) }
    delete this.cache[c]
    if (!opts.silent) this.changed(c)
    await done(tx)
  }
  async clear(c) {
    const tx = this.db.transaction(c, 'readwrite')
    tx.objectStore(c).clear()
    this.mem[c].clear(); delete this.cache[c]
    this.changed(c)
    await done(tx)
  }

  async setMeta(k, v) {
    this.meta[k] = v
    const tx = this.db.transaction('meta', 'readwrite')
    tx.objectStore('meta').put({ k, v })
    await done(tx)
  }
  getMeta(k, def) { return k in this.meta ? this.meta[k] : def }

  /* ---------- очередь отправки (облако) ---------- */
  async putOps(ops) {
    if (!ops.length) return
    const tx = this.db.transaction('outbox', 'readwrite')
    const st = tx.objectStore('outbox')
    for (const op of ops) {
      st.put(op)
      const i = this.outbox.findIndex((x) => x.oid === op.oid)
      if (i >= 0) this.outbox[i] = op; else this.outbox.push(op)
    }
    this.outbox.sort((a, b) => a.seq - b.seq)
    await done(tx)
  }
  async removeOps(oids) {
    if (!oids.length) return
    const set = new Set(oids)
    const tx = this.db.transaction('outbox', 'readwrite')
    const st = tx.objectStore('outbox')
    for (const id of oids) st.delete(id)
    this.outbox = this.outbox.filter((o) => !set.has(o.oid))
    await done(tx)
  }

  /* ---------- события ---------- */
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn) }
  changed(c) {
    this.pending.add(c)
    if (this.scheduled) return
    this.scheduled = true
    queueMicrotask(() => {
      this.scheduled = false
      const set = new Set(this.pending)
      this.pending.clear()
      for (const fn of this.listeners) { try { fn(set) } catch (e) { console.error(e) } }
    })
  }

  close() { try { this.db.close() } catch (_) {} }
  async destroy() {
    this.close()
    await new Promise((res) => { const r = indexedDB.deleteDatabase(this.dbName); r.onsuccess = r.onerror = r.onblocked = () => res() })
  }
}
