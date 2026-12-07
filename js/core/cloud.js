import { updateCatalog } from './seed.js'
// Режим «облако»: локальные данные + очередь отправки + загрузка изменений + обновления в реальном времени.
// Всё, что сделано без интернета, копится в очереди и уходит на сервер, когда связь появится.
import PocketBase, { BaseAuthStore } from '../../vendor/pocketbase.es.js'
import { uid, clone, sleep } from './util.js'
import { effects, cleanRec } from './session.js'
import { Accounts } from './accounts.js'

const FULL = ['settings', 'users', 'invites'] // маленькие — загружаем целиком (ловим удаления)
const WINDOW = { sales: 40, moves: 120, shifts: 120, audit: 45, orders: 40 }
const ORDER = ['settings', 'users', 'products', 'ingredients', 'stock', 'costs', 'tasks', 'orders', 'customers', 'days', 'sales', 'moves', 'shifts', 'expenses', 'invites', 'audit']

export function normServer(s) {
  s = String(s || '').trim().replace(/\/+$/, '')
  if (!s) return ''
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s
  return s
}

export function errKind(e) {
  if (!e) return 'unknown'
  if (e.isAbort) return 'abort'
  const st = e.status
  if (!st) return 'network'
  if (st === 401) return 'auth'
  if (st === 403) return 'forbidden'
  if (st === 404) return 'notfound'
  if (st === 429) return 'ratelimit'
  if (st >= 500) return 'server'
  return 'bad'
}

const FIELD_ERR = {
  validation_not_unique: 'уже занято', validation_required: 'обязательно', validation_min_text_constraint: 'слишком коротко',
  validation_max_text_constraint: 'слишком длинно', validation_invalid_format: 'неверный формат',
}
export function humanError(e) {
  if (!e) return 'Что-то пошло не так'
  if (typeof e === 'string') return e
  const st = e.status
  const resp = e.response || {}
  const m = String(resp.message || e.message || '')
  const ru = /[а-яё]/i.test(m)
  if (!st) return 'Нет связи с сервером. Проверьте интернет и адрес облака.'
  if (st === 400) {
    if (ru) return m
    if (/authenticate/i.test(m)) return 'Неверный логин или пароль.'
    const d = resp.data || {}
    const f = Object.keys(d)[0]
    if (f) return 'Поле «' + f + '»: ' + (FIELD_ERR[d[f].code] || d[f].message || 'ошибка')
    return 'Проверьте введённые данные.'
  }
  if (st === 401) return ru ? m : 'Нужно войти заново.'
  if (st === 403) return ru ? m : 'Нет прав на это действие.'
  if (st === 404) return ru ? m : 'Не найдено (возможно, уже удалено).'
  if (st === 429) return 'Слишком много попыток. Подождите минуту.'
  return 'Ошибка сервера (' + st + '). Попробуйте позже.'
}

function client(server, token, record) {
  const pb = new PocketBase(server, new BaseAuthStore())
  pb.autoCancellation(false)
  if (token) pb.authStore.save(token, record || null)
  return pb
}

/* ---------- Подключение: информация, создание облака, приглашение, вход ---------- */
export async function cloudInfo(server) {
  const pb = client(server)
  return pb.send('/api/astord/info', { method: 'GET', requestKey: null })
}
export async function cloudSetup(server, su, owner) {
  const pb = client(server)
  await pb.collection('_superusers').authWithPassword(su.email, su.password, { requestKey: null })
  const res = await pb.send('/api/astord/setup', { method: 'POST', body: owner, requestKey: null })
  return res // { token, record }
}
export async function cloudJoin(server, body) {
  const pb = client(server)
  return pb.send('/api/astord/join', { method: 'POST', body, requestKey: null })
}
export async function cloudLogin(server, username, password) {
  const pb = client(server)
  return pb.collection('users').authWithPassword(String(username).trim().toLowerCase(), password, { requestKey: null })
}
// Загрузить данные (перенос с устройства в облако). recs: {coll: [records]}
export async function uploadAll(server, token, recs, onProgress) {
  const pb = client(server, token)
  const order = ['ingredients', 'products', 'costs', 'tasks', 'expenses', 'shifts', 'moves', 'sales']
  const total = order.reduce((s, c) => s + (recs[c] || []).length, 0)
  let done = 0
  for (const c of order) {
    const list = recs[c] || []
    for (let i = 0; i < list.length; i += 50) {
      const part = list.slice(i, i + 50)
      for (let attempt = 0; ; attempt++) {
        try {
          const b = pb.createBatch()
          for (const r of part) b.collection(c).upsert(cleanForCreate(r))
          await b.send({ requestKey: null })
          break
        } catch (e) {
          if (attempt < 3 && ['network', 'server', 'ratelimit'].includes(errKind(e))) { await sleep(1500 * (attempt + 1)); continue }
          throw e
        }
      }
      done += part.length
      onProgress && onProgress(done, total)
    }
  }
  await pb.send('/api/astord/recompute', { method: 'POST', requestKey: null })
}

function cleanForCreate(r) {
  const o = cleanRec(r)
  delete o.created; delete o.updated
  return o
}
function diff(a, b) {
  const out = {}
  for (const k in b) if (JSON.stringify(a ? a[k] : undefined) !== JSON.stringify(b[k])) out[k] = b[k]
  return out
}

/* ====================== Синхронизация ====================== */
export class CloudBackend {
  constructor(S) {
    this.S = S
    this.store = S.store
    this.acc = S.acc
    this.subs = new Map()
    this.flight = null
    this.pushing = false
    this.syncing = null
    this.retry = 0
    this.lastFull = 0
    this.seq = 0
    this.stopped = false
  }

  get pb() {
    if (!this._pb) {
      this._pb = client(this.acc.server, this.acc.token, this.acc.record)
      // соединение реального времени оборвалось (сеть или сервер отключил) — перепроверяем доступ
      this._pb.realtime.onDisconnect = () => {
        if (this.stopped) return
        clearTimeout(this.rtTimer)
        this.rtTimer = setTimeout(() => { this.lastRefresh = 0; this.sync('realtime') }, 1200)
      }
      this._pb.authStore.onChange((token, record) => {
        if (!token) return
        this.acc.token = token
        if (record) this.acc.record = record
        Accounts.update(this.acc.key, { token, record: record || this.acc.record })
      })
    }
    return this._pb
  }

  async start(onProgress) {
    this.S.rebuildOverlay(this.store.outbox)
    this.onOnline = () => this.sync('online')
    this.onOffline = () => this.state()
    this.onVisible = () => { if (document.visibilityState === 'visible') this.sync('visible') }
    window.addEventListener('online', this.onOnline)
    window.addEventListener('offline', this.onOffline)
    document.addEventListener('visibilitychange', this.onVisible)
    this.timer = setInterval(() => {
      if (document.visibilityState !== 'visible') return
      if (this.store.outbox.length) this.push().catch(() => this.scheduleRetry())
      if (Date.now() - this.lastFull > 3 * 60000) this.sync('timer')
    }, 30000)
    const first = !this.store.getMeta('sync:products')
    if (first) {
      // новое устройство: дожидаемся загрузки данных (с прогрессом)
      await this.sync('first', onProgress)
      if (this.S.sync.state === 'error' && !this.store.getMeta('sync:products')) throw new Error(this.S.sync.error || 'Не удалось загрузить данные')
    } else {
      this.state()
      this.sync('start')
    }
  }

  stop() {
    this.stopped = true
    clearInterval(this.timer)
    window.removeEventListener('online', this.onOnline)
    window.removeEventListener('offline', this.onOffline)
    document.removeEventListener('visibilitychange', this.onVisible)
    try { this._pb && this._pb.realtime.unsubscribe() } catch (_) {}
  }

  state(patch = {}) {
    const online = navigator.onLine !== false
    const pending = this.store.outbox.length
    let st = patch.state || this.S.sync.state
    if (!online) st = 'offline'
    else if (st === 'offline') st = 'idle'
    this.S.setSync(Object.assign({}, patch, { state: st, pending }))
  }

  readable() {
    const S = this.S, c = (p) => S.can(p)
    const list = ['settings', 'users', 'products', 'ingredients', 'stock', 'tasks', 'sales', 'shifts']
    if (c('finance')) list.push('costs', 'expenses')
    if (c('stock')) list.push('moves')
    if (c('reports')) list.push('days')
    if (S.isOwner) list.push('invites', 'audit')
    const guests = S.mod('orders') || S.mod('loyalty')
    if (S.mod('orders') && (c('orders') || c('clients'))) list.push('orders')
    if (guests && (c('orders') || c('clients'))) list.push('customers')
    return ORDER.filter((x) => list.includes(x))
  }

  /* ---------- полный цикл ---------- */
  sync(reason, onProgress) {
    if (this.stopped) return Promise.resolve()
    if (this.syncing) { this.again = true; return this.syncing }
    this.syncing = (async () => {
      do {
        this.again = false
        if (navigator.onLine === false) { this.state({ state: 'offline' }); break }
        this.state({ state: 'syncing' })
        try {
          if (Date.now() - (this.lastRefresh || 0) > 60000) await this.refreshAuth()
          await this.push()
          await this.pull(onProgress)
          await updateCatalog(this.S)
          await this.subscribe()
          this.lastFull = Date.now()
          this.markSeen()
          this.retry = 0
          this.state({ state: 'ok', last: Date.now(), error: '' })
        } catch (e) {
          const k = errKind(e)
          if (e && e.astord === 'auth') this.state({ state: 'auth', error: 'Нужно войти заново' })
          else if (e && e.astord === 'revoked') { /* уже обработано */ }
          else {
            this.state({ state: k === 'network' ? 'offline' : 'error', error: humanError(e) })
            this.scheduleRetry()
          }
          break
        }
      } while (this.again && !this.stopped)
    })().finally(() => { this.syncing = null })
    return this.syncing
  }

  // «был(а) в сети» для владельца — не чаще раза в 30 минут
  markSeen() {
    const me = this.S.idx.users.get(this.acc.uid)
    if (!me || Date.now() - (me.seen || 0) < 30 * 60000) return
    this.S.update('users', me.id, { seen: Date.now() }).catch(() => {})
  }

  scheduleRetry() {
    clearTimeout(this.retryTimer)
    const ms = Math.min(60000, 2000 * Math.pow(2, this.retry++))
    this.retryTimer = setTimeout(() => this.sync('retry'), ms)
  }

  async refreshAuth() {
    try {
      const res = await this.pb.collection('users').authRefresh({ requestKey: null })
      this.lastRefresh = Date.now()
      if (res && res.record) await this.apply('users', [res.record])
    } catch (e) {
      const k = errKind(e)
      if (k === 'auth') return this.authLost()
      if (k === 'forbidden' || k === 'notfound') return this.revoked(k === 'forbidden' ? 'Владелец отключил ваш доступ.' : 'Ваш аккаунт удалён владельцем.')
      throw e
    }
  }
  async authLost() {
    this.state({ state: 'auth', error: 'Нужно войти заново' })
    this.S.emit(new Set(['_auth']))
    const err = new Error('auth'); err.astord = 'auth'; throw err
  }
  async revoked(msg) {
    this.stop()
    this.S.revokedMsg = msg
    this.S.emit(new Set(['_revoked']))
    const err = new Error('revoked'); err.astord = 'revoked'; throw err
  }
  // повторный вход (пароль сменили или сессия истекла)
  async relogin(password) {
    const u = this.S.me.username || this.acc.username
    const res = await this.pb.collection('users').authWithPassword(u, password, { requestKey: null })
    this.lastRefresh = Date.now()
    await this.apply('users', [res.record])
    this.sync('relogin')
    return res
  }

  /* ---------- загрузка с сервера ---------- */
  async pull(onProgress) {
    const colls = this.readable()
    let i = 0
    for (const c of colls) {
      onProgress && onProgress(i++, colls.length, c)
      try { await this.pullColl(c) } catch (e) {
        // ошибка в одной коллекции не должна останавливать остальные
        if (['network', 'server', 'auth', 'ratelimit', 'abort'].includes(errKind(e))) throw e
        console.warn('pull', c, e)
      }
    }
    onProgress && onProgress(colls.length, colls.length, '')
    // права могли измениться — убрать то, что больше нельзя видеть
    await this.purgeUnreadable(colls)
  }

  async pullColl(c) {
    const col = this.pb.collection(c)
    if (FULL.includes(c)) {
      const list = await col.getFullList({ batch: 500, requestKey: null })
      const ids = new Set(list.map((r) => r.id))
      const gone = this.store.raw(c).filter((r) => !ids.has(r.id) && !this.pendingFor(c, r.id).length).map((r) => r.id)
      await this.apply(c, list)
      if (gone.length) await this.store.del(c, gone)
      return
    }
    const key = 'sync:' + c
    const last = this.store.getMeta(key, '')
    let filter = ''
    if (last) filter = `updated >= "${last}"`
    else if (WINDOW[c]) filter = `ts >= ${Date.now() - WINDOW[c] * 86400000}`
    let page = 1, max = last
    for (;;) {
      const res = await col.getList(page, 500, { filter, sort: 'updated,id', skipTotal: true, requestKey: null })
      await this.apply(c, res.items)
      for (const r of res.items) if (r.updated > max) max = r.updated
      if (res.items.length < 500) break
      page++
    }
    if (max !== last) await this.store.setMeta(key, max)
  }

  async purgeUnreadable(readable) {
    const ok = new Set(readable)
    for (const c of ['costs', 'expenses', 'moves', 'days', 'invites', 'audit', 'orders', 'customers']) {
      if (!ok.has(c) && this.store.mem[c].size) { await this.store.clear(c); await this.store.setMeta('sync:' + c, '') }
    }
    // продажи и смены чужих сотрудников, если отчёты больше не доступны
    if (!this.S.can('reports')) {
      const me = this.acc.uid
      for (const c of ['sales', 'shifts']) {
        const foreign = this.store.raw(c).filter((r) => r.by !== me).map((r) => r.id)
        if (foreign.length) await this.store.del(c, foreign, { silent: false })
      }
    }
  }

  pendingFor(c, id) { return this.store.outbox.filter((o) => o.coll === c && o.id === id) }

  // применить записи с сервера, сохранив поверх ещё не отправленные локальные изменения
  async apply(c, recs) {
    if (!recs || !recs.length) return
    const out = [], ops = []
    for (const r0 of recs) {
      const r = cleanRec(r0)
      const pend = this.pendingFor(c, r.id)
      if (!pend.length) { out.push(r); continue }
      const merged = Object.assign({}, r)
      for (const o of pend) Object.assign(merged, o.data)
      out.push(merged)
      const first = pend[0]
      if (first.kind === 'update' && !(this.flight && this.flight.has(first.oid))) {
        first.base = r
        first.eff = effects(c, r, merged)
        ops.push(first)
      }
    }
    await this.store.put(c, out)
    if (ops.length) { await this.store.putOps(ops); this.overlayChanged() }
    if (c === 'users') {
      const me = recs.find((x) => x.id === this.acc.uid)
      if (me) {
        const rec = cleanRec(me)
        Accounts.update(this.acc.key, { name: rec.name, record: rec })
        this.acc.record = rec
      }
    }
  }

  /* ---------- реальное время ---------- */
  async subscribe() {
    const want = new Set(this.readable())
    this.subsKey = [...want].join()
    for (const [c, unsub] of this.subs) {
      if (!want.has(c)) { try { await unsub() } catch (_) {} this.subs.delete(c) }
    }
    for (const c of want) {
      if (this.subs.has(c)) continue
      try {
        const unsub = await this.pb.collection(c).subscribe('*', (e) => this.onEvent(c, e), { requestKey: null })
        this.subs.set(c, unsub)
      } catch (e) { if (errKind(e) === 'network') throw e }
    }
  }
  async onEvent(c, e) {
    if (this.stopped) return
    try {
      if (e.action === 'delete') {
        if (c === 'users' && e.record.id === this.acc.uid) return this.revoked('Ваш аккаунт удалён владельцем.')
        await this.store.del(c, [e.record.id])
      } else {
        await this.apply(c, [e.record])
        // функции включили/выключили — подтянуть или убрать нужные данные
        if (c === 'settings') this.checkReadable()
        if (c === 'users' && e.record.id === this.acc.uid) {
          if (e.record.active === false) return this.revoked('Владелец отключил ваш доступ.')
          // права изменились — обновить подписки и данные
          this.sync('perms')
        }
      }
    } catch (err) { if (!err || !err.astord) console.error(err) }
  }

  /* ---------- отправка ---------- */
  async wrote(coll, before, after, patch) {
    const flight = this.flight || new Set()
    const ex = this.store.outbox.find((o) => o.coll === coll && o.id === after.id && !flight.has(o.oid))
    let op
    if (ex) {
      op = ex
      if (op.kind === 'create') op.data = cleanForCreate(after)
      else op.data = Object.assign({}, op.data, patch || diff(before, after))
      op.eff = effects(coll, op.base, after)
    } else {
      const isCreate = !before
      op = {
        oid: uid(), seq: Date.now() * 1000 + (this.seq++ % 1000), coll, id: after.id, kind: isCreate ? 'create' : 'update',
        data: isCreate ? cleanForCreate(after) : Object.assign({}, patch || diff(before, after)),
        base: before ? cleanRec(before) : null, eff: effects(coll, before, after), ts: Date.now(),
      }
    }
    await this.store.putOps([op])
    this.overlayChanged()
    this.state()
    this.schedulePush()
    if (coll === 'settings') setTimeout(() => this.checkReadable(), 50)
  }
  // набор доступных коллекций изменился (включили онлайн-заказы и т. п.) — догрузить данные и подписаться
  checkReadable() { if (this.subsKey !== undefined && this.readable().join() !== this.subsKey) this.sync('settings') }
  overlayChanged() {
    this.S.rebuildOverlay(this.store.outbox)
    this.S.emit(new Set(['stock', 'days', 'orders']))
  }
  schedulePush() {
    clearTimeout(this.pushTimer)
    this.pushTimer = setTimeout(() => this.push().catch((e) => {
      this.state({ state: errKind(e) === 'network' ? 'offline' : 'error', error: humanError(e) })
      this.scheduleRetry()
    }), 250)
  }

  async push() {
    if (this.pushing || this.stopped || navigator.onLine === false) return
    this.pushing = true
    try {
      for (let guard = 0; guard < 200 && this.store.outbox.length; guard++) {
        const ops = this.store.outbox.slice(0, 40)
        const r = await this.send(ops)
        if (r.done.length || r.rejected.length) await this.ack(r.done, r.rejected)
        if (r.stop) { if (r.err) throw r.err; break }
      }
    } finally {
      this.pushing = false
      this.state()
    }
  }

  body(op) {
    const d = Object.assign({}, op.data)
    delete d.created; delete d.updated; delete d.collectionId; delete d.collectionName
    if (op.kind !== 'create') delete d.id
    return d
  }

  async send(ops) {
    this.flight = new Set(ops.map((o) => o.oid))
    try {
      const b = this.pb.createBatch()
      for (const op of ops) {
        if (op.kind === 'create') b.collection(op.coll).create(this.body(op))
        else b.collection(op.coll).update(op.id, this.body(op))
      }
      await b.send({ requestKey: null })
      return { done: ops, rejected: [] }
    } catch (e) {
      const k = errKind(e)
      if (k === 'auth') { try { await this.authLost() } catch (_) {} return { done: [], rejected: [], stop: true } }
      if (k !== 'bad' && k !== 'forbidden' && k !== 'notfound') return { done: [], rejected: [], stop: true, err: e }
      return this.sendEach(ops)
    } finally {
      this.flight = null
    }
  }

  async sendEach(ops) {
    const done = [], rejected = []
    for (const op of ops) {
      try {
        if (op.kind === 'create') await this.pb.collection(op.coll).create(this.body(op), { requestKey: null })
        else await this.pb.collection(op.coll).update(op.id, this.body(op), { requestKey: null })
        done.push(op)
      } catch (e) {
        const k = errKind(e)
        if (k === 'auth') { try { await this.authLost() } catch (_) {} return { done, rejected, stop: true } }
        if (k === 'network' || k === 'server' || k === 'ratelimit' || k === 'abort') return { done, rejected, stop: true, err: e }
        // запись уже была создана (связь оборвалась после отправки) — считаем успешной
        if (op.kind === 'create' && e.status === 400 && e.response && e.response.data && e.response.data.id) { done.push(op); continue }
        rejected.push({ op, msg: humanError(e) })
      }
    }
    return { done, rejected }
  }

  async ack(done, rejected) {
    const all = done.concat(rejected.map((x) => x.op))
    const touchesStock = all.some((o) => o.coll === 'sales' || o.coll === 'moves')
    try {
      if (touchesStock) {
        await this.refreshStock()
        if (this.S.can('reports')) {
          const days = new Set()
          for (const o of all) for (const d of ((o.eff && o.eff.days) || [])) days.add(d.day)
          await this.refreshDays([...days])
        }
      }
    } catch (e) { /* не страшно — обновится при следующей синхронизации */ }
    for (const { op, msg } of rejected) {
      try {
        if (op.kind === 'create') await this.store.del(op.coll, [op.id])
        else if (op.base) await this.store.put(op.coll, op.base)
      } catch (_) {}
      await this.logReject(op, msg)
    }
    await this.store.removeOps(all.map((o) => o.oid))
    this.overlayChanged()
  }

  async refreshStock() {
    const list = await this.pb.collection('stock').getFullList({ batch: 500, requestKey: null })
    await this.apply('stock', list)
  }
  async refreshDays(days) {
    if (!days.length) return
    for (let i = 0; i < days.length; i += 30) {
      const part = days.slice(i, i + 30)
      const filter = part.map((d) => `day="${d}"`).join(' || ')
      const list = await this.pb.collection('days').getFullList({ filter, requestKey: null })
      await this.apply('days', list)
    }
  }

  async logReject(op, msg) {
    const list = this.store.getMeta('rejects', [])
    list.unshift({ ts: Date.now(), coll: op.coll, kind: op.kind, msg })
    await this.store.setMeta('rejects', list.slice(0, 30))
    this.S.lastReject = { coll: op.coll, msg }
    this.S.emit(new Set(['_reject']))
  }

  /* ---------- прочее ---------- */
  async fetchRange(coll, from, to) {
    const local = this.store.loadedFrom[coll]
    if (local !== undefined && from >= local) return this.store.range(coll, from, to)
    if (navigator.onLine === false) return this.store.range(coll, from, to)
    try {
      const list = await this.pb.collection(coll).getFullList({ batch: 500, filter: `ts >= ${from} && ts <= ${to}`, requestKey: null })
      const recs = list.map(cleanRec)
      await this.store.put(coll, recs, { silent: true })
      const pend = new Map()
      for (const o of this.store.outbox) if (o.coll === coll) pend.set(o.id, Object.assign({}, pend.get(o.id) || {}, o.data))
      return recs.map((r) => (pend.has(r.id) ? Object.assign({}, r, pend.get(r.id)) : r))
    } catch (e) {
      return this.store.range(coll, from, to)
    }
  }

  async call(path, body) {
    return this.pb.send(path, { method: 'POST', body: body || {}, requestKey: null })
  }
  // push-уведомления этого устройства
  async pushKey() { return (await this.pb.send('/api/astord/push/key', { method: 'GET', requestKey: null })).key }
  async pushSave(sub, pref) { return this.call('/api/astord/push/sub', Object.assign({ pref }, sub)) }
  async pushDrop(endpoint) { return this.call('/api/astord/push/unsub', { endpoint }) }
  async pushTest(endpoint) { return this.call('/api/astord/push/test', { endpoint }) }
  async changeMyPassword(oldPassword, password) {
    const res = await this.call('/api/astord/me/password', { oldPassword, password })
    this.pb.authStore.save(res.token, res.record)
    return res
  }
  async exportAll() {
    const out = {}
    for (const c of this.readable()) out[c] = (await this.pb.collection(c).getFullList({ batch: 500, requestKey: null })).map(cleanRec)
    return out
  }
}
