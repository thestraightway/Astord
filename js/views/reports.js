// Отчёты: выручка, сравнение с прошлым периодом, графики, тепловая карта, топ напитков, сотрудники, чеки.
import { h, $ } from '../ui/dom.js'
import { icon } from '../ui/icons.js'
import { sheet, toast, haptic, confirmDlg } from '../ui/ui.js'
import { rub, num, r2, pct, signPct, fdate, ftime, fdt, today, shiftDay, dayStart, dayEnd, WD, monthName, plural, download, toLocalInput, fromLocalInput } from '../core/util.js'
import { payTitle } from '../core/perms.js'
import { statsFromDays, statsFromSales, expensesIn, periodKeys, sizeOf, itemTitle, canEditSale, rebuildSale, products as productList, syrups, syrShort, needsSyrup } from '../core/model.js'

const PERIODS = [['today', 'Сегодня'], ['yest', 'Вчера'], ['week', '7 дней'], ['month', 'Месяц'], ['prev', 'Прошлый месяц'], ['year', 'Год'], ['custom', 'Период…']]

function range(V) {
  const t = today(), d = new Date()
  const ym = (y, m) => y + '-' + String(m + 1).padStart(2, '0') + '-01'
  switch (V.per || 'today') {
    case 'yest': return [shiftDay(t, -1), shiftDay(t, -1)]
    case 'week': return [shiftDay(t, -6), t]
    case 'month': return [ym(d.getFullYear(), d.getMonth()), t]
    case 'prev': { const p = new Date(d.getFullYear(), d.getMonth() - 1, 1); const from = ym(p.getFullYear(), p.getMonth()); return [from, shiftDay(ym(d.getFullYear(), d.getMonth()), -1)] }
    case 'year': return [d.getFullYear() + '-01-01', t]
    case 'custom': return [V.from || shiftDay(t, -30), V.to || t]
    default: return [t, t]
  }
}
const nDays = (a, b) => periodKeys(a, b).length
function prevRange(a, b) { const n = nDays(a, b); return [shiftDay(a, -n), shiftDay(a, -1)] }
function label(a, b) { return a === b ? fdate(a) : fdate(a) + ' — ' + fdate(b) }

export default {
  id: 'reports',
  title: (S) => (S.can('reports') ? 'Отчёты' : 'Мои продажи'),
  deps: ['days', 'sales', 'costs', 'expenses', 'products', 'users'],

  head(S) { return S.can('reports') ? h`<button class="hbtn" data-a="csv" aria-label="Выгрузить">${icon('download')}</button>` : '' },

  render(S, V) {
    V.per = V.per || 'today'
    const [from, to] = range(V)
    const full = S.can('reports')
    const n = nDays(from, to)
    const key = from + '|' + to
    if (!full && V.ownKey !== key) loadOwn(S, V, from, to)
    let cur, prev
    if (full) { cur = statsFromDays(S, from, to); const [pa, pb] = prevRange(from, to); prev = statsFromDays(S, pa, pb) }
    else {
      const map = new Map((V.own || []).map((x) => [x.id, x]))
      for (const x of S.store.raw('sales')) if (x.by === S.me.id && x.day >= from && x.day <= to) map.set(x.id, x)
      cur = statsFromSales(S, [...map.values()], from, to); prev = null
    }
    const a = cur.acc
    const fin = S.fin
    const exp = fin && S.mod('expenses') ? expensesIn(S, from, to) : null
    const gross = a.rev - (a.cost || 0)
    const avg = a.n ? a.rev / a.n : 0
    const pa = prev ? prev.acc : null
    const delta = (c, p) => (pa && (c || p) ? h`<span class="delta ${c >= p ? 'up' : 'down'}">${signPct(c, p)}</span>` : '')
    return h`<div class="pad">
      <div class="chips">${PERIODS.map(([k, t]) => h`<button class="chip ${V.per === k ? 'on' : ''}" data-a="per" data-k="${k}">${t}</button>`)}</div>
      <div class="period-label">${label(from, to)}${pa ? h` <span class="sub">· сравнение с ${label(...prevRange(from, to))}</span>` : ''}</div>
      <div class="kpis">
        <div class="kpi wide accent"><div class="k">Выручка</div><div class="v">${rub(a.rev)} ${delta(a.rev, pa ? pa.rev : 0)}</div>
          <div class="d">${a.n} ${plural(a.n, 'чек', 'чека', 'чеков')} · средний ${rub(avg)} · ${a.cups || 0} ${plural(a.cups || 0, 'напиток', 'напитка', 'напитков')}</div></div>
        ${fin ? h`
        <div class="kpi"><div class="k">Себестоимость</div><div class="v">${rub(a.cost)}</div><div class="d">фудкост ${pct(a.cost, a.rev)}%</div></div>
        <div class="kpi"><div class="k">Валовая прибыль</div><div class="v">${rub(gross)}</div><div class="d">${a.rev ? pct(gross, a.rev) + '% от выручки' : ''}</div></div>
        ${exp ? h`<div class="kpi"><div class="k">Расходы</div><div class="v">${rub(exp.opex)}</div><div class="d">${exp.stock ? 'закупки ' + rub(exp.stock) + ' — в себестоимости' : 'аренда, зарплата и др.'}</div></div>
        <div class="kpi"><div class="k">Чистая прибыль</div><div class="v ${gross - exp.opex < 0 ? 'neg' : ''}">${rub(gross - exp.opex)}</div><div class="d">валовая − расходы</div></div>` : ''}` : ''}
        ${a.disc ? h`<div class="kpi"><div class="k">Скидки</div><div class="v">${rub(a.disc)}</div></div>` : ''}
        ${S.mod('togo') && a.n ? h`<div class="kpi"><div class="k">С собой</div><div class="v">${pct(a.togo || 0, a.n)}%</div><div class="d">${a.togo || 0} из ${a.n} чеков</div></div>` : ''}
      </div>
      ${chart(S, V, cur, from, to, n)}
      ${n >= 7 && full ? heatmap(cur) : ''}
      ${a.n ? payBlock(a) : ''}
      ${full && a.by && Object.keys(a.by).length > 1 ? staffBlock(S, a) : ''}
      ${a.n ? topBlock(S, V, cur, fin) : ''}
      ${checksBlock(S, V, from, to)}
      ${!a.n && !(V.list && V.list.length) ? h`<div class="empty">${icon('chart')}<div>За этот период продаж нет</div></div>` : ''}
    </div>`
  },

  actions: {
    per: (el, S, V) => {
      if (el.dataset.k === 'custom') return customSheet(S, V)
      V.per = el.dataset.k; V.listKey = null; V.sel = null; haptic(); window.App.refresh()
    },
    tip: (el, S, V) => { const cap = $('.view.on .chart-cap'); if (cap) cap.textContent = el.dataset.tip; for (const b of el.parentNode.children) b.classList.toggle('on', b === el); haptic() },
    sortTop: (el, S, V) => { V.sortTop = el.dataset.k; window.App.refresh() },
    moreTop: (el, S, V) => { V.topAll = true; window.App.refresh() },
    loadChecks: (el, S, V) => { V.showChecks = true; window.App.refresh() },
    moreChecks: (el, S, V) => { V.limit = (V.limit || 50) + 100; window.App.refresh() },
    q: (el, S, V) => { V.q = el.value; clearTimeout(V.qt); V.qt = setTimeout(() => { const pos = el.selectionStart; window.App.render('reports'); const i = $('.view.on .checks-search input'); if (i) { i.focus(); try { i.setSelectionRange(pos, pos) } catch (_) {} } }, 150) },
    sale: (el, S, V) => {
      if (V.sel) { const id = el.dataset.id; V.sel.has(id) ? V.sel.delete(id) : V.sel.add(id); haptic(); window.App.refresh(); return }
      saleSheet(S, V, el.dataset.id)
    },
    selMode: (el, S, V) => { V.sel = V.sel ? null : new Set(); window.App.refresh() },
    selAll: (el, S, V) => { const ids = (V.list || []).filter((s) => !s.deleted && canEditSale(S, s)).map((s) => s.id); V.sel = V.sel && V.sel.size === ids.length ? new Set() : new Set(ids); window.App.refresh() },
    delSel: async (el, S, V) => {
      const list = (V.list || []).filter((s) => V.sel.has(s.id))
      if (!list.length) return
      const sum = list.reduce((t, s) => t + s.total, 0)
      if (!(await confirmDlg(`Удалить ${list.length} ${plural(list.length, 'чек', 'чека', 'чеков')}?`, `На сумму ${rub(sum)}. Ингредиенты вернутся на склад.`, 'Удалить', true))) return
      for (const s of list) await S.remove('sales', s.id, s)
      V.sel = null; V.listKey = null; haptic('success'); toast('Удалено: ' + list.length)
    },
    csv: async (el, S, V) => {
      const [from, to] = range(V)
      const list = (await S.backend.fetchRange('sales', dayStart(from), dayEnd(to))).filter((s) => !s.deleted).sort((a, b) => a.ts - b.ts)
      const q = (v) => '"' + String(v).replace(/"/g, '""') + '"'
      const rows = [['Дата', 'Время', 'Сотрудник', 'Оплата', 'Где', 'Напиток', 'Кол-во', 'Цена', 'Сумма', 'Скидка чека', 'Итого чека'].join(';')]
      for (const s of list) for (const i of s.items) rows.push([fdate(s.day, true), ftime(s.ts), q(S.userName(s.by)), payTitle(s.pay), s.togo ? 'с собой' : 'в зале', q(itemTitle(S, i)), i.q, i.pr, r2(i.q * i.pr), s.disc || 0, s.total].join(';'))
      download(`prodazhi_${from}_${to}.csv`, '﻿' + rows.join('\n'), 'text/csv;charset=utf-8')
      toast('Файл сохранён в «Загрузки»')
    },
  },
}

async function loadOwn(S, V, from, to) {
  V.ownKey = from + '|' + to
  const list = await S.backend.fetchRange('sales', dayStart(from), dayEnd(to))
  V.own = list.filter((s) => s.by === S.me.id && !s.deleted)
  if (window.App.cur === 'reports') window.App.render('reports')
}

function chart(S, V, cur, from, to, n) {
  let cols = []
  if (n === 1) {
    const d = cur.perDay[0] && cur.perDay[0].d
    const hr = (d && d.hr) || {}
    const hrs = Object.keys(hr).map(Number)
    const lo = Math.min(7, ...hrs), hi = Math.max(21, ...hrs)
    for (let x = lo; x <= hi; x++) cols.push({ l: String(x), v: num(hr[x]), tip: `${x}:00–${x + 1}:00 — ${rub(num(hr[x]))}` })
  } else if (n <= 62) {
    cols = cur.perDay.map(({ k, d }) => ({ l: String(+k.slice(8)), v: d ? d.rev : 0, tip: `${fdate(k)} (${WD[new Date(dayStart(k)).getDay()]}) — ${rub(d ? d.rev : 0)}${d ? ', ' + d.n + ' чек.' : ''}`, we: [0, 6].includes(new Date(dayStart(k)).getDay()) }))
  } else {
    const m = new Map()
    for (const { k, d } of cur.perDay) { const mk = k.slice(0, 7); m.set(mk, (m.get(mk) || 0) + (d ? d.rev : 0)) }
    cols = [...m.entries()].map(([mk, v]) => ({ l: monthName(+mk.slice(5) - 1).slice(0, 3), v, tip: `${monthName(+mk.slice(5) - 1)} ${mk.slice(0, 4)} — ${rub(v)}` }))
  }
  const max = Math.max(1, ...cols.map((c) => c.v))
  if (!cols.some((c) => c.v)) return ''
  const best = cols.reduce((m, c) => (c.v > m.v ? c : m), cols[0])
  return h`<div class="card chart">
    <div class="chart-title">${n === 1 ? 'По часам' : n <= 62 ? 'По дням' : 'По месяцам'}</div>
    <div class="chart-cap">Пик: ${best.tip}</div>
    <div class="bars">${cols.map((c) => h`<button class="bar-col ${c === best ? 'on' : ''} ${c.we ? 'we' : ''}" data-a="tip" data-tip="${c.tip}"><span class="bar" style="height:${Math.max(2, (c.v / max) * 100)}%"></span><span class="bar-l">${c.l}</span></button>`)}</div>
  </div>`
}

function heatmap(cur) {
  // средняя выручка по дню недели и часу
  const grid = Array.from({ length: 7 }, () => ({}))
  const cnt = Array(7).fill(0)
  let lo = 23, hi = 0
  for (const { k, d } of cur.perDay) {
    const wd = (new Date(dayStart(k)).getDay() + 6) % 7
    cnt[wd]++
    if (!d || !d.hr) continue
    for (const x in d.hr) { const hr = +x; grid[wd][hr] = (grid[wd][hr] || 0) + num(d.hr[x]); if (num(d.hr[x])) { lo = Math.min(lo, hr); hi = Math.max(hi, hr) } }
  }
  if (lo > hi) return ''
  lo = Math.min(lo, 8); hi = Math.max(hi, 21)
  let max = 0
  for (let w = 0; w < 7; w++) for (let x = lo; x <= hi; x++) { const v = cnt[w] ? (grid[w][x] || 0) / cnt[w] : 0; grid[w][x] = v; max = Math.max(max, v) }
  const names = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']
  const hours = []; for (let x = lo; x <= hi; x++) hours.push(x)
  return h`<div class="card">
    <div class="chart-title">Когда больше всего гостей</div>
    <div class="sub">Средняя выручка по дням недели и часам</div>
    <div class="heat" style="--cols:${hours.length}">
      <span></span>${hours.map((x) => h`<span class="hl">${x % 2 === 0 ? x : ''}</span>`)}
      ${names.map((n, w) => h`<span class="hl">${n}</span>${hours.map((x) => { const v = grid[w][x] || 0; return h`<span class="hc" style="--a:${max ? (v / max).toFixed(2) : 0}" title="${n} ${x}:00 — ${rub(v)}"></span>` })}`)}
    </div></div>`
}

function payBlock(a) {
  const total = a.rev || 1
  const keys = Object.keys(a.pay || {}).filter((k) => a.pay[k])
  return h`<div class="card"><div class="chart-title">Оплата</div>
    <div class="split">${keys.map((k) => h`<span class="split-${k}" style="flex:${a.pay[k]}"></span>`)}</div>
    <div class="list flat">${keys.map((k) => h`<div class="row"><span class="dot pay-${k}"></span><span class="main"><span class="t">${payTitle(k)}</span></span><span class="end"><b>${rub(a.pay[k])}</b> <span class="sub">${pct(a.pay[k], total)}%</span></span></div>`)}</div></div>`
}

function staffBlock(S, a) {
  const list = Object.entries(a.by).sort((x, y) => y[1][1] - x[1][1])
  return h`<div class="list-title">Сотрудники</div><div class="list">${list.map(([id, v]) => h`<div class="row"><span class="main"><span class="t">${S.userName(id)}</span><span class="s">${v[0]} ${plural(v[0], 'чек', 'чека', 'чеков')} · средний ${rub(v[0] ? v[1] / v[0] : 0)}</span></span><b class="end">${rub(v[1])}</b></div>`)}</div>`
}

function topBlock(S, V, cur, fin) {
  // объединяем дни: ключ товара|размер → [кол-во, выручка, себестоимость]
  const m = new Map()
  for (const { k, d } of cur.perDay) {
    if (!d || !d.it) continue
    const end = dayEnd(k)
    for (const key in d.it) {
      const [q, rev] = d.it[key]
      const [p, sk] = key.split('|')
      const x = m.get(key) || { key, p, sk, q: 0, rev: 0, cost: 0 }
      x.q += num(q); x.rev += num(rev); if (fin) x.cost += S.costAt(p, sk, end) * num(q)
      m.set(key, x)
    }
  }
  const sort = V.sortTop || 'rev'
  const list = [...m.values()].sort((a, b) => (sort === 'q' ? b.q - a.q : sort === 'profit' ? (b.rev - b.cost) - (a.rev - a.cost) : b.rev - a.rev))
  const total = list.reduce((s, x) => s + x.rev, 0) || 1
  const shown = V.topAll ? list : list.slice(0, 10)
  const name = (x) => { const p = S.store.get('products', x.p); const z = sizeOf(p, x.sk); return p ? p.name + (z && z.l ? ' ' + z.l : '') : 'Удалённый напиток' }
  return h`<div class="list-title row-title">Что продаётся
    <span class="seg mini">${[['rev', 'выручка'], ['q', 'штуки'], ...(fin ? [['profit', 'прибыль']] : [])].map(([k, t]) => h`<button class="${sort === k ? 'on' : ''}" data-a="sortTop" data-k="${k}">${t}</button>`)}</span></div>
    <div class="list">${shown.map((x, i) => h`<div class="row top-row"><span class="rank">${i + 1}</span><span class="main"><span class="t">${name(x)}</span>
      <span class="s">${x.q} шт · ${pct(x.rev, total)}% выручки${fin ? ' · прибыль ' + rub(x.rev - x.cost) : ''}</span>
      <span class="meter"><span style="width:${Math.max(2, (x.rev / (list[0] ? Math.max(...list.map((y) => y.rev)) : 1)) * 100)}%"></span></span></span>
      <b class="end">${rub(x.rev)}</b></div>`)}
    ${!V.topAll && list.length > 10 ? h`<button class="row more" data-a="moreTop">Показать все (${list.length})</button>` : ''}</div>`
}

function checksBlock(S, V, from, to) {
  const key = from + '|' + to
  if (V.listKey !== key) {
    V.listKey = key; V.list = null; V.limit = 50
    S.backend.fetchRange('sales', dayStart(from), dayEnd(to)).then((list) => {
      if (V.listKey !== key) return
      V.list = list.filter((s) => S.can('reports') || s.by === S.me.id).sort((a, b) => b.ts - a.ts)
      if (window.App.cur === 'reports') window.App.render('reports')
    })
  } else if (V.list) {
    // свежие изменения из памяти (новые чеки, правки)
    const mem = S.store.raw('sales').filter((s) => s.day >= from && s.day <= to && (S.can('reports') || s.by === S.me.id))
    const map = new Map(V.list.map((s) => [s.id, s]))
    for (const s of mem) map.set(s.id, s)
    V.list = [...map.values()].sort((a, b) => b.ts - a.ts)
  }
  const all = (V.list || []).filter((s) => !s.deleted)
  const q = (V.q || '').trim().toLowerCase()
  const list = q ? all.filter((s) => s.items.some((i) => itemTitle(S, i).toLowerCase().includes(q)) || String(s.total).includes(q) || S.userName(s.by).toLowerCase().includes(q)) : all
  const canBulk = S.can('salesall') || S.can('salesown')
  return h`<div class="list-title row-title">Чеки ${V.list ? h`<span class="sub">${all.length}</span>` : ''}
      ${canBulk && all.length ? h`<button class="link" data-a="selMode">${V.sel ? 'Отмена' : 'Выбрать'}</button>` : ''}</div>
    ${V.sel ? h`<div class="btns"><button class="btn sec" data-a="selAll">Выбрать все</button>${V.sel.size ? h`<button class="btn danger" data-a="delSel">Удалить (${V.sel.size})</button>` : ''}</div>` : ''}
    ${all.length > 8 ? h`<div class="search-bar inline checks-search"><span class="search-ic">${icon('search')}</span><input type="search" placeholder="Найти чек: напиток, сумма, сотрудник" value="${V.q || ''}" data-i="q"></div>` : ''}
    ${!V.list ? h`<div class="card sub center"><span class="spin"></span> Загружаем чеки…</div>` : !list.length ? (all.length ? h`<div class="card sub center">Ничего не найдено</div>` : '') : h`<div class="list">
      ${list.slice(0, V.limit || 50).map((s) => h`<button class="row ${V.sel && V.sel.has(s.id) ? 'selected' : ''}" data-a="sale" data-id="${s.id}">
        ${V.sel ? h`<span class="checkbox ${V.sel.has(s.id) ? 'on' : ''}">${icon('check')}</span>` : ''}
        <span class="main"><span class="t">${from === to ? '' : fdate(s.day) + ', '}${ftime(s.ts)} · ${payTitle(s.pay)}${s.togo ? h` <span class="tag info">с собой</span>` : ''}${s.ets ? h` <span class="tag warn">изменён</span>` : ''}</span>
        <span class="s">${s.items.map((i) => itemTitle(S, i) + (i.q > 1 ? ' ×' + i.q : '')).join(', ')}${S.can('reports') && s.by !== S.me.id ? ' · ' + S.userName(s.by) : ''}</span></span>
        <b class="end">${rub(s.total)}</b></button>`)}
      ${list.length > (V.limit || 50) ? h`<button class="row more" data-a="moreChecks">Показать ещё (${list.length - (V.limit || 50)})</button>` : ''}</div>`}`
}

function customSheet(S, V) {
  const [a, b] = range(Object.assign({}, V, { per: 'custom' }))
  sheet({
    title: 'Период',
    render: () => h`<div class="two"><div class="field"><label>С</label><input type="date" name="from" value="${V.from || a}"></div><div class="field"><label>По</label><input type="date" name="to" value="${V.to || b}" max="${today()}"></div></div>
      <button class="btn big full" data-a="ok">Показать</button>`,
    actions: {
      ok: (el, sh) => {
        let f = sh.val('from'), t = sh.val('to')
        if (!f || !t) return
        if (f > t) [f, t] = [t, f]
        V.from = f; V.to = t; V.per = 'custom'; V.listKey = null
        sh.close(); window.App.refresh()
      },
    },
  })
}

/* ---------------- Чек: просмотр и правка ---------------- */
export function saleSheet(S, V, id) {
  const find = () => (V && V.list ? V.list.find((x) => x.id === id) : null) || S.store.get('sales', id)
  const state = { edit: false, d: null }
  const sh = sheet({
    title: () => (state.edit ? 'Изменить чек' : 'Чек'),
    tall: true,
    head: () => (state.edit ? h`<button class="btn sm" data-a="save">Сохранить</button>` : canEditSale(S, find() || {}) && !(find() || {}).deleted ? h`<button class="hbtn" data-a="edit">${icon('edit')}</button>` : ''),
    render: () => {
      const s = find()
      if (!s) return h`<div class="empty">Чек не найден</div>`
      if (!state.edit) {
        return h`
          <div class="sale-head"><b>${rub(s.total)}</b><span class="sub">${fdt(s.ts)} · ${payTitle(s.pay)}${s.togo ? ' · с собой' : ''}</span>
          <span class="sub">${S.userName(s.by)}${s.ets ? ' · изменён ' + fdt(s.ets) + (s.eby ? ' (' + S.userName(s.eby) + ')' : '') : ''}</span>
          ${s.ord || s.cust ? h`<span class="sub">${s.ord ? 'Онлайн-заказ' + (S.order(s.ord) ? ' № ' + S.order(s.ord).num : '') : ''}${s.ord && s.cust ? ' · ' : ''}${s.cust ? 'гость ' + ((S.guest(s.cust) || {}).name || '') + (S.guest(s.cust) ? ' № ' + S.guest(s.cust).no : '') : ''}${s.gift ? ' · подарок по карте' : ''}</span>` : ''}</div>
          ${s.deleted ? h`<div class="banner warn">Чек удалён</div>` : ''}
          <div class="list">${s.items.map((i) => h`<div class="row"><span class="main"><span class="t">${itemTitle(S, i)}</span><span class="s">${i.q} × ${rub(i.pr)}</span></span><b class="end">${rub(i.q * i.pr)}</b></div>`)}
          ${s.disc ? h`<div class="row"><span class="main"><span class="t">Скидка</span></span><b class="end">−${rub(s.disc)}</b></div>` : ''}</div>
          ${S.fin ? h`<p class="hint">Себестоимость ${rub(s.items.reduce((t, i) => t + S.costAt(i.p, i.k, s.ts) * i.q, 0))}</p>` : ''}
          ${canEditSale(S, s) && !s.deleted ? h`<button class="btn ghost full danger-t" data-a="del">${icon('trash')} Удалить чек</button>` : ''}
          ${!canEditSale(S, s) && !s.deleted ? h`<p class="hint">${S.can('salesown') ? 'Свои чеки можно исправлять только в день продажи.' : 'Исправлять чеки может управляющий.'}</p>` : ''}`
      }
      const d = state.d
      const sub = d.items.reduce((t, i) => t + num(i.q) * num(i.pr), 0)
      return h`
        <div class="field"><label>Дата и время</label><input type="datetime-local" value="${toLocalInput(d.ts)}" data-i="ts" max="${toLocalInput(Date.now())}"></div>
        <div class="list">${d.items.map((i, n) => h`<div class="row cart-row"><span class="main"><span class="t">${itemTitle(S, i)}</span>
          <span class="s price-edit">${icon('edit')}<input value="${i.pr}" inputmode="decimal" data-i="pr" data-n="${n}"> ₽</span></span>
          <div class="stepper sm"><button data-a="m" data-n="${n}">${i.q > 1 ? icon('minus') : icon('x')}</button><b>${i.q}</b><button data-a="p" data-n="${n}">${icon('plus')}</button></div></div>`)}</div>
        <button class="btn sec full" data-a="addItem">${icon('plus')} Добавить напиток</button>
        ${S.mod('togo') ? h`<div class="seg"><button class="${!d.togo ? 'on' : ''}" data-a="togo" data-v="0">В зале</button><button class="${d.togo ? 'on' : ''}" data-a="togo" data-v="1">С собой</button></div>` : ''}
        <div class="seg pay">${(S.settings.pay || ['cash', 'card', 'transfer']).map((k) => h`<button class="${d.pay === k ? 'on' : ''}" data-a="pay" data-v="${k}">${payTitle(k)}</button>`)}</div>
        ${S.mod('discount') && S.can('discount') ? h`<div class="field inline"><label>Скидка, ₽</label><input value="${d.disc || ''}" inputmode="decimal" data-i="disc"></div>` : ''}
        <div class="sum-line"><span>Итого</span><b class="tot">${rub(Math.max(0, sub - num(d.disc)))}</b></div>
        <p class="hint">Склад и отчёты пересчитаются автоматически.</p>
        <button class="btn ghost full danger-t" data-a="del">${icon('trash')} Удалить чек</button>`
    },
    actions: {
      edit: () => { const s = find(); state.d = JSON.parse(JSON.stringify({ items: s.items, pay: s.pay, togo: s.togo, ts: s.ts, disc: s.disc || 0 })); state.edit = true; sh.update() },
      ts: (el) => { state.d.ts = Math.min(Date.now(), fromLocalInput(el.value)) },
      pr: (el) => { state.d.items[+el.dataset.n].pr = num(el.value); tot() },
      disc: (el) => { state.d.disc = num(el.value); tot() },
      m: (el) => { const i = state.d.items[+el.dataset.n]; i.q--; if (i.q <= 0) state.d.items.splice(+el.dataset.n, 1); sh.update() },
      p: (el) => { state.d.items[+el.dataset.n].q++; sh.update() },
      togo: (el) => { state.d.togo = el.dataset.v === '1'; sh.update() },
      pay: (el) => { state.d.pay = el.dataset.v; sh.update() },
      addItem: () => pickProduct(S, (it) => { const ex = state.d.items.find((x) => x.p === it.p && x.k === it.k && x.sy === it.sy && x.pr === it.pr); if (ex) ex.q++; else state.d.items.push(it); sh.update() }),
      save: async () => {
        const s = find()
        if (!state.d.items.length) return remove()
        const patch = rebuildSale(S, s, state.d)
        const after = await S.update('sales', s.id, patch, s)
        if (V && V.list) { const i = V.list.findIndex((x) => x.id === s.id); if (i >= 0) V.list[i] = after }
        state.edit = false; haptic('success'); toast('Чек изменён'); sh.update(); window.App.refresh()
      },
      del: () => remove(),
    },
  })
  function tot() { const d = state.d; const sub = d.items.reduce((t, i) => t + num(i.q) * num(i.pr), 0); const el = sh.find('.tot'); if (el) el.textContent = rub(Math.max(0, sub - num(d.disc))) }
  async function remove() {
    const s = find()
    if (!(await confirmDlg('Удалить чек на ' + rub(s.total) + '?', 'Ингредиенты вернутся на склад. Действие попадёт в журнал.', 'Удалить', true))) return
    const after = await S.remove('sales', s.id, s)
    if (V && V.list) { const i = V.list.findIndex((x) => x.id === s.id); if (i >= 0) V.list[i] = after }
    sh.close(); haptic('success'); toast('Чек удалён', { action: { label: 'Вернуть', fn: () => S.update('sales', s.id, { deleted: false }, after) } })
    window.App.refresh()
  }
  return sh
}

// Выбор напитка (для добавления в существующий чек)
function pickProduct(S, cb) {
  const st = { p: null }
  sheet({
    title: 'Добавить напиток',
    tall: true,
    render: () => {
      if (!st.p) {
        const list = productList(S)
        const cats = [...new Set(list.map((p) => p.cat))]
        return h`${cats.map((c) => h`<div class="list-title">${c}</div><div class="list">${list.filter((p) => p.cat === c).map((p) => h`<button class="row nav" data-a="p" data-id="${p.id}"><span class="main"><span class="t">${p.name}</span><span class="s">${p.sizes.map((z) => (z.l ? z.l + ' ' : '') + rub(z.price)).join(' · ')}</span></span>${icon('right', 'chev')}</button>`)}</div>`)}`
      }
      const p = st.p
      return h`<div class="list-title">${p.name}</div><div class="list">${p.sizes.map((z) => h`<button class="row nav" data-a="z" data-k="${z.k}" data-sy=""><span class="main"><span class="t">${z.l || 'Стандарт'}</span></span><b class="end">${rub(z.price)}</b></button>`)}</div>
        ${S.mod('syrups') && needsSyrup(p) && syrups(S).length ? h`<div class="list-title">С сиропом</div><div class="list">${p.sizes.map((z) => syrups(S).map((sy) => h`<button class="row nav" data-a="z" data-k="${z.k}" data-sy="${sy.id}"><span class="main"><span class="t">${z.l || 'Стандарт'} + ${syrShort(S, sy.id)}</span></span><b class="end">${rub(z.price)}</b></button>`))}</div>` : ''}`
    },
    actions: {
      p: (el, sh) => { st.p = S.store.get('products', el.dataset.id); sh.update(); sh.body.scrollTop = 0 },
      z: (el, sh) => {
        const p = st.p, z = sizeOf(p, el.dataset.k), sy = el.dataset.sy
        cb({ p: p.id, k: z.k, sy, syn: sy ? syrShort(S, sy) : '', n: p.name + (z.l ? ' ' + z.l : ''), q: 1, pr: z.price })
        sh.close()
      },
    },
  })
}
