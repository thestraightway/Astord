// Перенос данных из первой версии приложения (один файл, localStorage 'coffee_app_v1').
import { E, dayKey, uid } from './util.js'
import { ingId, prodId, OLD_ING_IDS, OLD_PROD_IDS, sid } from './seed.js'

const KEY = 'coffee_app_v1'
export function hasLegacy() {
  try { const d = JSON.parse(localStorage.getItem(KEY)); return !!(d && d.products && d.ing) } catch (_) { return false }
}
export function legacySummary() {
  try { const d = JSON.parse(localStorage.getItem(KEY)); return { sales: (d.sales || []).length, products: (d.products || []).length } } catch (_) { return null }
}

const pad = (p, s) => sid(p, String(s || uid()))
function newIng(old) { if (!old) return ''; if (old === E.SYR) return E.SYR; return OLD_ING_IDS.includes(old) ? ingId(old) : pad('i', old) }
function newProd(old) { return OLD_PROD_IDS.includes(old) ? prodId(old) : pad('p', old) }
function mapUse(u) { const out = {}; for (const k in u || {}) { const n = newIng(k); if (n && n !== E.SYR) out[n] = E.rq((out[n] || 0) + E.num(u[k])) } return out }

export function legacyRecords(byUser) {
  let d
  try { d = JSON.parse(localStorage.getItem(KEY)) } catch (_) { return null }
  if (!d || !d.products || !d.ing) return null
  // в старой v1 сироп был одним ингредиентом 'syrup', в v2 — 'bean_milk' отдельно
  const ingredients = [], moves = [], products = [], costs = [], sales = [], expenses = [], tasks = []
  const now = Date.now()
  Object.values(d.ing).forEach((i, n) => {
    const id = i.id === 'bean_milk' ? ingId('bean_esp') : newIng(i.id)
    if (ingredients.find((x) => x.id === id)) return
    ingredients.push({ id, name: i.name, unit: i.unit || 'г', grp: i.group || 'Прочее', min: E.num(i.min), sort: n, prep: null, deleted: false })
  })
  const stockByNew = {}
  for (const i of Object.values(d.ing)) {
    const id = i.id === 'bean_milk' ? ingId('bean_esp') : newIng(i.id)
    stockByNew[id] = E.rq((stockByNew[id] || 0) + E.num(i.stock))
  }
  const keys = 'abcdefgh'
  d.products.forEach((p, n) => {
    const id = newProd(p.id)
    const sizes = (p.sizes || []).map((z, j) => {
      const r = {}
      for (const k in z.r || {}) { const nk = k === 'syrup' ? E.SYR : (k === 'bean_milk' ? ingId('bean_esp') : newIng(k)); r[nk] = E.rq((r[nk] || 0) + E.num(z.r[k])) }
      const pk = {}
      for (const k in z.pk || {}) pk[newIng(k)] = E.num(z.pk[k])
      return { k: keys[j], l: z.l || '', price: E.num(z.price), r, pk }
    })
    products.push({ id, name: p.name, cat: p.cat || 'Прочее', sizes, tech: p.tech || '', syr: !!p.syr, stop: false, sort: n, deleted: false })
    const c = {}, est = {}
    ;(p.sizes || []).forEach((z, j) => { c[keys[j]] = E.num(z.cost); if (z.est) est[keys[j]] = true })
    costs.push({ id: pad('c', p.id + 'l'), product: id, ts: 0, c, est, by: byUser, deleted: false })
  })
  for (const s of d.sales || []) {
    const items = (s.items || []).map((i) => {
      const pid = newProd(i.pid)
      const sy = i.sy ? newIng(i.sy) : ''
      return { p: pid, k: keys[i.si || 0] || 'a', sy, syn: '', n: i.name || '?', q: E.num(i.qty) || 1, pr: E.num(i.price) }
    })
    sales.push({
      id: pad('s', s.id), ts: s.ts, day: dayKey(s.ts), h: new Date(s.ts).getHours(), by: byUser, shift: '', pay: s.pay || 'card',
      togo: !!s.togo, items, total: E.num(s.total), disc: 0, use: mapUse(s.use), note: '', eby: '', ets: 0, deleted: false,
    })
  }
  for (const e of d.expenses || []) {
    expenses.push({ id: pad('e', e.id), ts: e.ts, day: dayKey(e.ts), by: byUser, cat: e.cat || 'Прочее', amount: E.num(e.amount), note: e.note || '', ing: '', qty: 0, deleted: false })
  }
  ;(d.tasks || []).forEach((t, n) => tasks.push({ id: pad('t', t.id), title: t.text, note: '', kind: 'once', who: '', due: '', done: t.done ? now : 0, doneby: t.done ? byUser : '', doneday: '', sort: n, cby: byUser, deleted: false }))
  // текущие остатки → инвентаризация на момент переноса
  for (const id in stockByNew) {
    if (!stockByNew[id]) continue
    moves.push({ id: uid(), ts: now, day: dayKey(now), by: byUser, ing: id, type: 'set', qty: stockByNew[id], use: {}, note: 'Перенос из прошлой версии', exp: '', deleted: false })
  }
  return { name: (d.settings && d.settings.name) || 'ASTORD', ingredients, products, costs, sales, moves, expenses, tasks }
}
