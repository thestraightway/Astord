// Режим «один на устройстве»: всё хранится локально, склад и отчёты считаются здесь же.
import { E, uid, clone, dayKey } from './util.js'
import { effects } from './session.js'

export class SoloBackend {
  constructor(S) { this.S = S; this.store = S.store }

  async start() {
    this.S.setSync({ state: 'local', pending: 0 })
    // первый запуск: склад и отчёты пусты, но могли быть импортированы данные — пересчитать
    if (!this.store.getMeta('solo:init')) {
      await this.rebuildAll()
      await this.store.setMeta('solo:init', Date.now())
    }
  }
  stop() {}

  async wrote(coll, before, after) {
    if (coll !== 'sales' && coll !== 'moves') return
    await this.apply(effects(coll, before, after))
  }

  async apply(eff) {
    const today = dayKey()
    const stock = new Map()
    const rec = (ing) => {
      if (!stock.has(ing)) {
        const cur = this.S.idx.stock.get(ing)
        stock.set(ing, cur ? clone(cur) : { id: uid(), ing, qty: 0, anchor: 0, used: {} })
      }
      return stock.get(ing)
    }
    for (const x of eff.stock) {
      const st = rec(x.ing)
      E.stockApply(st, x.d, x.ts)
      if (x.used) E.usedAdd(st, x.day, x.used, today)
    }
    if (stock.size) await this.store.put('stock', [...stock.values()])
    for (const ing of new Set(eff.sets.map((x) => x.ing))) await this.recomputeStock(ing)
    const days = new Map()
    for (const x of eff.days) {
      if (!days.has(x.day)) {
        const cur = this.S.idx.days.get(x.day)
        days.set(x.day, cur ? clone(cur) : { id: uid(), day: x.day, data: E.emptyDay() })
      }
      E.dayAdd(days.get(x.day).data, x.c, x.sign)
    }
    if (days.size) await this.store.put('days', [...days.values()])
  }

  // Остаток от последней инвентаризации + всё, что было после неё
  async recomputeStock(ing, cache) {
    const moves = cache ? cache.movesByIng.get(ing) || [] : await this.store.byIndex('moves', 'ing', ing)
    let anchor = 0, qty = 0
    for (const m of moves) if (m.type === 'set' && !m.deleted && m.ts >= anchor) { anchor = m.ts; qty = E.num(m.qty) }
    const sales = cache ? cache.sales : await this.store.range('sales', anchor + 1, Infinity)
    for (const s of sales) {
      if (s.deleted || s.ts <= anchor) continue
      const u = E.obj(s.use)
      if (u[ing]) qty -= E.num(u[ing])
    }
    const allMoves = cache ? cache.moves : await this.store.range('moves', anchor + 1, Infinity)
    for (const m of allMoves) {
      if (m.deleted || m.ts <= anchor || m.type === 'set') continue
      const d = E.moveDelta(m)
      if (d[ing]) qty += d[ing]
    }
    const cur = this.S.idx.stock.get(ing)
    const rec = cur ? clone(cur) : { id: uid(), ing, used: {} }
    rec.qty = E.rq(qty); rec.anchor = anchor
    await this.store.put('stock', rec)
  }

  // Полный пересчёт склада и отчётов (кнопка «Пересчитать» и после импорта)
  async rebuildAll() {
    const sales = await this.store.allFromDB('sales')
    const moves = await this.store.allFromDB('moves')
    const movesByIng = new Map()
    for (const m of moves) { if (!movesByIng.has(m.ing)) movesByIng.set(m.ing, []); movesByIng.get(m.ing).push(m) }
    const ings = new Set([...this.store.raw('ingredients').map((i) => i.id), ...movesByIng.keys()])
    for (const s of sales) for (const k in E.obj(s.use)) ings.add(k)
    const cache = { sales, moves, movesByIng }
    for (const ing of ings) await this.recomputeStock(ing, cache)
    // расход по дням
    const today = dayKey(), from = E.shiftDay(today, -(E.USED_DAYS - 1))
    const used = new Map()
    const add = (ing, day, q) => { if (!q || day < from) return; if (!used.has(ing)) used.set(ing, {}); const u = used.get(ing); u[day] = E.rq((u[day] || 0) + q) }
    for (const s of sales) if (!s.deleted) { const u = E.obj(s.use); for (const k in u) add(k, s.day, E.num(u[k])) }
    for (const m of moves) {
      if (m.deleted) continue
      if (m.type === 'waste') add(m.ing, m.day, E.num(m.qty))
      if (m.type === 'prep') { const u = E.obj(m.use); for (const k in u) add(k, m.day, E.num(u[k])) }
    }
    const stockRecs = this.store.raw('stock').map((r) => Object.assign({}, r, { used: used.get(r.ing) || {} }))
    await this.store.put('stock', stockRecs)
    // отчёты по дням
    const days = new Map()
    for (const s of sales) {
      if (s.deleted || !s.day) continue
      if (!days.has(s.day)) days.set(s.day, E.emptyDay())
      E.dayAdd(days.get(s.day), E.dayContrib(s), 1)
    }
    await this.store.clear('days')
    await this.store.put('days', [...days.entries()].map(([day, data]) => ({ id: uid(), day, data })))
  }

  async fetchRange(coll, from, to) { return this.store.range(coll, from, to) }
}
