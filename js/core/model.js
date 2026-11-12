// Действия предметной области: продажа, смены, склад, себестоимость, отчёты.
import { E, uid, dayKey, dayEnd, shiftDay, num, r2, plural } from './util.js'
import { isStockExpense } from './perms.js'

export const sizeOf = (p, k) => (p && p.sizes ? p.sizes.find((z) => z.k === k) : null) || null
export const ingName = (S, id) => { if (id === E.SYR) return 'Сироп на выбор'; const i = S.store.get('ingredients', id); return i ? i.name : 'удалённая позиция' }
export const ingUnit = (S, id) => { if (id === E.SYR) return 'мл'; const i = S.store.get('ingredients', id); return i ? i.unit : '' }
export const syrups = (S) => S.store.all('ingredients').filter((i) => i.grp === 'Сиропы').sort((a, b) => (a.sort || 0) - (b.sort || 0))
export const syrShort = (S, id) => { const i = S.store.get('ingredients', id); if (!i) return 'сироп'; const n = i.name.replace(/^сироп\s+/i, '') || i.name; return n[0].toUpperCase() + n.slice(1) }
export const needsSyrup = (p) => !!p && (p.syr || (p.sizes || []).some((z) => z.r && z.r[E.SYR] != null))
export const products = (S) => S.store.all('products').slice().sort((a, b) => (a.sort || 0) - (b.sort || 0) || a.name.localeCompare(b.name))
export const categories = (S) => { const out = []; for (const p of products(S)) if (!out.includes(p.cat)) out.push(p.cat); return out }
export const itemTitle = (S, i) => (i.n || '?') + (i.sy ? ' + ' + (i.syn || syrShort(S, i.sy)) : '')

/* ---------- Заготовки ---------- */
export const PREP_GROUP = 'Заготовки'
const PREP_ORDER = ['Базовые заготовки', 'Заготовки для лимонадов', 'Заготовки для чаёв']
export const preps = (S) => S.store.all('ingredients').filter((i) => i.prep || i.grp === PREP_GROUP).sort((a, b) => (a.sort || 0) - (b.sort || 0) || a.name.localeCompare(b.name))
export function prepSections(list) {
  const out = []
  for (const i of list) { const s = (i.prep && i.prep.sec) || 'Прочие заготовки'; if (!out.includes(s)) out.push(s) }
  const rank = (s) => { const i = PREP_ORDER.indexOf(s); return i < 0 ? (s === 'Прочие заготовки' ? 99 : 50) : i }
  return out.sort((a, b) => rank(a) - rank(b))
}
// В каких напитках используется заготовка: [{p, z, q}]
export function prepUsedIn(S, id) {
  const out = []
  for (const p of products(S)) for (const z of p.sizes || []) { const q = num((z.r || {})[id]); if (q > 0) out.push({ p, z, q }) }
  return out
}

/* ---------- Продажа ---------- */
export function cartLine(S, c, togo) {
  const p = S.store.get('products', c.p), z = sizeOf(p, c.k)
  if (!p || !z) return null
  return {
    item: { p: p.id, k: z.k, sy: c.sy || '', syn: c.sy ? syrShort(S, c.sy) : '', n: p.name + (z.l ? ' ' + z.l : ''), q: c.q, pr: c.pr != null ? c.pr : z.price },
    use: S.mod('stock') ? E.itemUse(p, z.k, c.sy, c.q, togo && S.mod('togo'), S.settings.syrupMl) : {},
  }
}

export function currentShift(S) {
  if (!S.mod('shifts')) return null
  return S.store.all('shifts').find((s) => s.by === S.me.id && !s.closed) || null
}

export async function sell(S, cart, { pay = 'card', togo = false, disc = 0, note = '', cust = '', gift = 0 } = {}) {
  const items = [], use = {}
  for (const c of cart) {
    const l = cartLine(S, c, togo)
    if (!l) continue
    items.push(l.item); E.mergeUse(use, l.use)
  }
  if (!items.length) throw new Error('Чек пустой')
  const sub = items.reduce((s, i) => s + i.q * i.pr, 0)
  disc = Math.min(Math.max(0, r2(disc)), sub)
  const ts = Date.now()
  const sh = currentShift(S)
  return S.create('sales', {
    ts, day: dayKey(ts), h: new Date(ts).getHours(), by: S.me.id, shift: sh ? sh.id : '', pay,
    togo: !!togo, items, total: r2(sub - disc), disc, use, note, eby: '', ets: 0, cust: cust || '', gift: cust && gift ? 1 : 0, ord: '',
  })
}

/* ---------- Онлайн-заказы ---------- */
export const ORDER_ST = {
  new: { t: 'Новый', cls: 'bad' }, accepted: { t: 'Готовим', cls: 'warn' }, ready: { t: 'Готов', cls: 'good' },
  done: { t: 'Выдан', cls: '' }, cancelled: { t: 'Отменён', cls: '' },
}
export const isActiveOrder = (o) => o.status === 'new' || o.status === 'accepted' || o.status === 'ready'
// Выдать заказ: пробить чек по ценам из заказа (как увидел гость), списать склад по текущей тех. карте
export async function sellOrder(S, o, pay) {
  const items = [], use = {}
  for (const i of o.items || []) {
    items.push({ p: i.p, k: i.k, sy: i.sy || '', syn: i.syn || '', n: i.n, q: num(i.q), pr: num(i.pr) })
    const p = S.store.get('products', i.p)
    if (S.mod('stock') && p && sizeOf(p, i.k)) E.mergeUse(use, E.itemUse(p, i.k, i.sy, i.q, o.togo && S.mod('togo'), S.settings.syrupMl))
  }
  const sub = items.reduce((t, i) => t + i.q * i.pr, 0)
  const disc = Math.min(sub, r2(num(o.disc)))
  const ts = Date.now()
  const sh = currentShift(S)
  return S.create('sales', {
    ts, day: dayKey(ts), h: new Date(ts).getHours(), by: S.me.id, shift: sh ? sh.id : '', pay, togo: !!o.togo, items,
    total: r2(sub - disc), disc, use, note: 'Заказ № ' + o.num + (o.name ? ' · ' + o.name : ''), eby: '', ets: 0, ord: o.id, cust: o.cust || '', gift: 0,
  })
}
// Подарок по карте гостя: самый дорогой напиток в чеке (не дороже лимита из настроек)
export function giftValue(S, prices) {
  const max = prices.length ? Math.max(...prices) : 0
  const cap = num(S.settings.loyalty.max)
  return cap > 0 ? Math.min(max, cap) : max
}
export function guestLine(S, g) {
  const parts = ['№ ' + g.no]
  if (g.n) parts.push(g.n + ' ' + plural(g.n, 'покупка', 'покупки', 'покупок'))
  if (S.mod('loyalty')) parts.push('★ ' + (g.st || 0) + '/' + (S.settings.loyalty.every || 7) + (g.free ? ' · подарков: ' + g.free : ''))
  return parts.join(' · ')
}

// Пересобрать чек после правки (позиции, оплата, время, скидка)
export function rebuildSale(S, sale, patch) {
  const s = Object.assign({}, sale, patch)
  const items = s.items
  const use = {}
  if (S.mod('stock')) {
    for (const i of items) {
      const p = S.store.get('products', i.p)
      if (p && sizeOf(p, i.k)) E.mergeUse(use, E.itemUse(p, i.k, i.sy, i.q, s.togo && S.mod('togo'), S.settings.syrupMl))
    }
  }
  const sub = items.reduce((t, i) => t + num(i.q) * num(i.pr), 0)
  const disc = Math.min(Math.max(0, r2(num(s.disc))), sub)
  return {
    items, use, disc, total: r2(sub - disc), pay: s.pay, togo: !!s.togo, ts: s.ts, day: dayKey(s.ts), h: new Date(s.ts).getHours(),
    note: s.note || '', eby: S.me.id, ets: Date.now(),
  }
}

export function canEditSale(S, sale) {
  if (S.can('salesall')) return true
  return S.can('salesown') && sale.by === S.me.id && sale.day === dayKey()
}

/* ---------- Смены ---------- */
export async function openShift(S, cash0) {
  const now = Date.now()
  return S.create('shifts', { ts: now, by: S.me.id, opened: now, closed: 0, cash0: r2(num(cash0)), cash1: 0, ops: [], sum: {}, note: '' })
}
export async function shiftSales(S, sh) {
  const to = sh.closed || Date.now()
  const list = await S.backend.fetchRange('sales', sh.opened - 1, to + 1)
  return list.filter((s) => !s.deleted && s.by === sh.by && (s.shift === sh.id || (!s.shift && s.ts >= sh.opened && s.ts <= to)))
}
export function shiftSummary(sh, sales) {
  const sum = { n: sales.length, rev: 0, cash: 0, card: 0, transfer: 0, cups: 0 }
  for (const s of sales) {
    sum.rev += s.total
    sum[s.pay] = (sum[s.pay] || 0) + s.total
    for (const i of s.items) sum.cups += num(i.q)
  }
  const ops = (sh.ops || []).reduce((t, o) => t + num(o.amt), 0)
  sum.ops = r2(ops)
  sum.expected = r2(num(sh.cash0) + (sum.cash || 0) + ops)
  for (const k of ['rev', 'cash', 'card', 'transfer']) sum[k] = r2(sum[k] || 0)
  return sum
}
export async function closeShift(S, sh, cash1, note) {
  const sum = shiftSummary(sh, await shiftSales(S, sh))
  sum.diff = r2(num(cash1) - sum.expected)
  return S.update('shifts', sh.id, { closed: Date.now(), cash1: r2(num(cash1)), sum, note: note || '' })
}
export async function shiftOp(S, sh, amt, note) {
  const ops = (sh.ops || []).concat([{ ts: Date.now(), amt: r2(num(amt)), note: note || '' }])
  return S.update('shifts', sh.id, { ops })
}

/* ---------- Склад ---------- */
function move(S, ing, type, qty, extra = {}) {
  const ts = extra.ts || Date.now()
  return S.create('moves', Object.assign({ ts, day: dayKey(ts), by: S.me.id, ing, type, qty: E.rq(num(qty)), use: {}, note: '', exp: '' }, extra, { ts }))
}
export async function stockIn(S, ing, qty, { sum = 0, note = '' } = {}) {
  let exp = ''
  if (sum > 0 && S.can('finance') && S.mod('expenses')) {
    const i = S.store.get('ingredients', ing)
    const e = await S.create('expenses', { ts: Date.now(), day: dayKey(), by: S.me.id, cat: i && i.grp === 'Расходники' ? 'Упаковка' : 'Закупка', amount: r2(sum), note: (i ? i.name : '') + (note ? ' · ' + note : ''), ing, qty: E.rq(num(qty)) })
    exp = e.id
  }
  return move(S, ing, 'in', qty, { note, exp })
}
export const stockWaste = (S, ing, qty, note) => move(S, ing, 'waste', qty, { note })
export async function inventory(S, entries, note = '') {
  const ts = Date.now()
  for (const e of entries) await move(S, e.ing, 'set', e.qty, { note, ts })
}
export async function prepBatch(S, ing, batches) {
  const i = S.store.get('ingredients', ing)
  if (!i || !i.prep) throw new Error('У заготовки нет рецепта')
  const k = num(batches) || 1
  const use = {}
  for (const c in i.prep.use || {}) use[c] = E.rq(num(i.prep.use[c]) * k)
  return move(S, ing, 'prep', num(i.prep.yield) * k, { use, note: k + ' парт.' })
}

// «Учитывается» — позицию хотя бы раз пересчитали (инвентаризация) или по ней был приход
export function isTracked(S, id) { const r = S.stockRec(id); return r.anchor > 0 || r.qty > 0 }
export function stockLevel(S, ing) {
  const i = typeof ing === 'string' ? S.store.get('ingredients', ing) : ing
  const q = S.stock(i.id), per = S.perDay(i.id, 7)
  const tracked = isTracked(S, i.id)
  const days = per > 0 ? q / per : null
  const low = tracked && (q <= 0 || (i.min > 0 && q <= i.min) || (days !== null && days < (S.settings.lowDays || 3)))
  return { q, per, days, low, out: tracked && q <= 0, tracked }
}

export function shoppingList(S, horizon = 7) {
  const out = []
  for (const i of S.store.all('ingredients')) {
    const lv = stockLevel(S, i)
    if (!lv.low) continue
    const target = Math.max(num(i.min) * 1.5, lv.per * horizon)
    const need = Math.max(0, target - lv.q)
    out.push({ i, lv, need: roundNice(need, i.unit) })
  }
  return out.sort((a, b) => (a.lv.days ?? -1) - (b.lv.days ?? -1))
}
function roundNice(q, unit) {
  if (q <= 0) return 0
  if (unit === 'шт') return Math.ceil(q)
  if (q >= 1000) return Math.ceil(q / 500) * 500
  if (q >= 100) return Math.ceil(q / 50) * 50
  return Math.ceil(q)
}

// Продукты, которые нельзя приготовить из-за нулевого остатка (для подсказки на кассе)
export function outOfStock(S, p) {
  if (!S.mod('stock')) return null
  for (const z of p.sizes || []) {
    for (const k in z.r || {}) {
      if (k === E.SYR) continue
      if (!S.store.get('ingredients', k)) continue
      const r = S.stockRec(k)
      if (r.anchor > 0 && r.qty <= 0) return ingName(S, k)
    }
    break
  }
  return null
}

/* ---------- Себестоимость ---------- */
export async function setCosts(S, productId, c, est = {}) {
  const prev = S.costRec(productId)
  if (prev && JSON.stringify(prev.c) === JSON.stringify(c) && JSON.stringify(prev.est || {}) === JSON.stringify(est)) return prev
  return S.create('costs', { product: productId, ts: Date.now(), c, est, by: S.me.id })
}
// цена за единицу по последним закупкам (рублей за 1 г / мл / шт)
export function ingPrice(S, ing) {
  const list = S.store.all('expenses').filter((e) => e.ing === ing && num(e.qty) > 0).sort((a, b) => b.ts - a.ts).slice(0, 3)
  if (!list.length) return null
  const sum = list.reduce((s, e) => s + num(e.amount), 0), q = list.reduce((s, e) => s + num(e.qty), 0)
  return q > 0 ? sum / q : null
}
export function calcCost(S, p, k, syrupId) {
  const z = sizeOf(p, k)
  if (!z) return null
  let cost = 0
  const missing = []
  for (const id in z.r || {}) {
    let ing = id
    if (id === E.SYR) { const s = syrupId || (syrups(S)[0] || {}).id; if (!s) continue; ing = s }
    const pr = ingPrice(S, ing)
    if (pr === null) { missing.push(ingName(S, ing)); continue }
    cost += pr * num(z.r[id])
  }
  return { cost: r2(cost), missing }
}

/* ---------- Отчёты ---------- */
export function periodKeys(from, to) { const out = []; for (let k = from; k <= to; k = shiftDay(k, 1)) out.push(k); return out }

export function statsFromDays(S, from, to) {
  const acc = E.emptyDay()
  const keys = periodKeys(from, to)
  const perDay = []
  let cost = 0
  for (const k of keys) {
    const d = S.day(k)
    perDay.push({ k, d })
    if (!d) continue
    E.dayAdd(acc, d, 1)
    if (S.fin) { const end = dayEnd(k); for (const key in d.it || {}) { const [p, sk] = key.split('|'); cost += S.costAt(p, sk, end) * num(d.it[key][0]) } }
  }
  acc.cost = r2(cost)
  return { acc, perDay }
}

// Статистика по списку чеков (для сотрудников без доступа к отчётам — свои продажи)
export function statsFromSales(S, sales, from, to) {
  const acc = E.emptyDay()
  const byDay = new Map()
  let cost = 0
  for (const s of sales) {
    if (s.deleted || s.day < from || s.day > to) continue
    const c = E.dayContrib(s)
    E.dayAdd(acc, c, 1)
    if (!byDay.has(s.day)) byDay.set(s.day, E.emptyDay())
    E.dayAdd(byDay.get(s.day), c, 1)
    if (S.fin) for (const i of s.items) cost += S.costAt(i.p, i.k, s.ts) * num(i.q)
  }
  acc.cost = r2(cost)
  return { acc, perDay: periodKeys(from, to).map((k) => ({ k, d: byDay.get(k) || null })) }
}

export function expensesIn(S, from, to) {
  const list = S.store.all('expenses').filter((e) => e.day >= from && e.day <= to)
  let opex = 0, stock = 0
  const byCat = {}
  for (const e of list) {
    if (isStockExpense(e.cat)) stock += num(e.amount); else opex += num(e.amount)
    byCat[e.cat] = (byCat[e.cat] || 0) + num(e.amount)
  }
  return { list, opex: r2(opex), stock: r2(stock), byCat }
}

export function newId() { return uid() }
