// Склад: остатки, «хватит на N дней», приход/списание, инвентаризация, список закупки, заготовки.
import { h, $ } from '../ui/dom.js'
import { icon } from '../ui/icons.js'
import { sheet, toast, haptic, confirmDlg } from '../ui/ui.js'
import { rub, num, r2, fqty, fnum, fdt, plural, shareText, uid, dayKey } from '../core/util.js'
import { stockLevel, stockIn, stockWaste, inventory, prepBatch, shoppingList, ingPrice, ingName } from '../core/model.js'

const UNITS = ['г', 'мл', 'шт', 'кг', 'л', 'уп']
const GROUP_HINT = ['Кофе и молочка', 'Сиропы', 'Добавки', 'Чай', 'Заготовки', 'Напитки и соки', 'Фрукты', 'Расходники']
const ings = (S) => S.store.all('ingredients').slice().sort((a, b) => (a.sort || 0) - (b.sort || 0) || a.name.localeCompare(b.name))
const groups = (S) => { const out = []; for (const i of ings(S)) if (!out.includes(i.grp)) out.push(i.grp); return out }
const perTxt = (lv, unit) => '~' + fqty(lv.per >= 10 ? Math.round(lv.per) : Math.round(lv.per * 10) / 10, unit) + ' в день'
function daysTxt(lv, unit) {
  if (!lv.tracked) return lv.per > 0 ? perTxt(lv, unit) + ' · остаток не внесён' : 'остаток не внесён'
  if (lv.per <= 0) return 'нет расхода за неделю'
  const d = lv.days
  if (d <= 0) return 'закончилось'
  return perTxt(lv, unit) + ' · хватит на ' + (d < 1 ? 'меньше дня' : Math.floor(d) + ' ' + plural(Math.floor(d), 'день', 'дня', 'дней'))
}

export default {
  id: 'stock',
  title: 'Склад',
  deps: ['ingredients', 'stock', 'moves', 'expenses'],

  head(S) {
    return h`${S.can('stockedit') ? h`<button class="hbtn" data-a="inv" aria-label="Инвентаризация">${icon('list')}</button>` : ''}
      ${S.can('stockmanage') ? h`<button class="hbtn" data-a="new" aria-label="Новая позиция">${icon('plus')}</button>` : ''}`
  },

  render(S, V) {
    V.f = V.f || 'all'
    const all = ings(S)
    const lv = new Map(all.map((i) => [i.id, stockLevel(S, i)]))
    const low = all.filter((i) => lv.get(i.id).low)
    const q = (V.q || '').trim().toLowerCase()
    let list = all
    if (q) list = list.filter((i) => i.name.toLowerCase().includes(q))
    else if (V.f === 'low') list = low
    else if (V.f !== 'all') list = list.filter((i) => i.grp === V.f)
    const gs = []
    for (const i of list) if (!gs.includes(i.grp)) gs.push(i.grp)
    const empty = all.length && all.filter((i) => lv.get(i.id).tracked).length < 3
    return h`<div class="pad">
      <div class="search-bar inline"><span class="search-ic">${icon('search')}</span><input type="search" placeholder="Поиск по складу" value="${V.q || ''}" data-i="q"></div>
      ${empty && S.can('stockedit') ? h`<button class="banner info tap" data-a="inv">${icon('info')}<span><b>Внесите текущие остатки</b><small>Пройдитесь по складу и запишите, сколько чего есть. Дальше каждый чек будет списывать ингредиенты сам.</small></span>${icon('right', 'chev')}</button>` : ''}
      ${low.length && !q ? h`<button class="banner warn tap" data-a="buy">${icon('cart')}<span><b>Заканчивается: ${low.length} ${plural(low.length, 'позиция', 'позиции', 'позиций')}</b><small>${low.slice(0, 4).map((i) => i.name).join(', ')}${low.length > 4 ? '…' : ''}</small></span>${icon('right', 'chev')}</button>` : ''}
      ${q ? '' : h`<div class="chips"><button class="chip ${V.f === 'all' ? 'on' : ''}" data-a="f" data-v="all">Все</button>
        ${low.length ? h`<button class="chip warn ${V.f === 'low' ? 'on' : ''}" data-a="f" data-v="low">Мало · ${low.length}</button>` : ''}
        ${groups(S).map((g) => h`<button class="chip ${V.f === g ? 'on' : ''}" data-a="f" data-v="${g}">${g}</button>`)}</div>`}
      ${gs.map((g) => h`<div class="list-title">${g}</div><div class="list">${list.filter((i) => i.grp === g).map((i) => {
        const l = lv.get(i.id)
        return h`<button class="row nav" data-a="open" data-id="${i.id}"><span class="main"><span class="t">${i.name}</span><span class="s ${l.low ? 'warn-t' : ''}">${daysTxt(l, i.unit)}${i.min ? ' · мин. ' + fqty(i.min, i.unit) : ''}</span></span>
          <b class="end ${!l.tracked ? 'faint' : l.q < 0 ? 'neg' : l.low ? 'warn-t' : ''}">${fqty(l.q, i.unit)}</b>${icon('right', 'chev')}</button>`
      })}</div>`)}
      ${!list.length ? h`<div class="empty">${icon('box')}<div>${q ? 'Ничего не найдено' : V.f === 'low' ? 'Всего хватает' : 'Склад пуст'}</div></div>` : ''}
      <p class="hint">Остатки уменьшаются сами с каждым чеком — по тех. картам. Раз в неделю-две делайте инвентаризацию, чтобы цифры совпадали с реальностью.</p>
    </div>`
  },

  actions: {
    q: (el, S, V) => { V.q = el.value; clearTimeout(V.t); V.t = setTimeout(() => { const pos = el.selectionStart; window.App.render('stock'); const i = $('.view.on .search-bar input'); if (i) { i.focus(); try { i.setSelectionRange(pos, pos) } catch (_) {} } }, 120) },
    f: (el, S, V) => { V.f = el.dataset.v; window.App.refresh() },
    open: (el, S) => itemSheet(S, el.dataset.id),
    inv: (el, S) => inventorySheet(S),
    buy: (el, S) => buySheet(S),
    new: (el, S) => editIngSheet(S, null),
  },
}

/* ---------------- Позиция склада ---------------- */
export function itemSheet(S, id) {
  const st = { mode: '', hist: null }
  const loadHist = async () => { const l = await S.store.byIndex('moves', 'ing', id); st.hist = l.filter((m) => !m.deleted).sort((a, b) => b.ts - a.ts).slice(0, 25); sh.update() }
  const off = window.App.watch((c) => { if (c.has('stock') || c.has('ingredients')) sh.update(); if (c.has('moves')) loadHist() })
  const sh = sheet({
    title: () => { const i = S.store.get('ingredients', id); return i ? i.name : '' },
    tall: true,
    onClose: off,
    head: () => (S.can('stockmanage') ? h`<button class="hbtn" data-a="edit">${icon('edit')}</button>` : ''),
    render: () => {
      const i = S.store.get('ingredients', id)
      if (!i || i.deleted) return h`<div class="empty">Позиция удалена</div>`
      const lv = stockLevel(S, i)
      const price = S.fin ? ingPrice(S, id) : null
      const T = { in: 'Приход', out: 'Списание', waste: 'Списание', set: 'Инвентаризация', prep: 'Заготовка' }
      const canPrep = S.mod('prep') && i.prep && i.prep.yield > 0 && S.can('stockedit')
      return h`
        <div class="stock-big ${lv.q < 0 ? 'neg' : lv.low ? 'warn' : ''}"><b>${fqty(lv.q, i.unit)}</b><span>${daysTxt(lv, i.unit)}</span></div>
        ${price ? h`<p class="hint center">Закупочная цена ≈ ${rub(price * (i.unit === 'г' || i.unit === 'мл' ? 1000 : 1))} за ${i.unit === 'г' ? 'кг' : i.unit === 'мл' ? 'л' : i.unit}</p>` : ''}
        ${S.can('stockedit') ? h`<div class="seg big">
          <button class="${st.mode === 'in' ? 'on' : ''}" data-a="mode" data-v="in">${icon('plus')} Приход</button>
          <button class="${st.mode === 'waste' ? 'on' : ''}" data-a="mode" data-v="waste">${icon('minus')} Списать</button>
          <button class="${st.mode === 'set' ? 'on' : ''}" data-a="mode" data-v="set">${icon('check')} Пересчёт</button></div>` : ''}
        ${st.mode ? h`<div class="card form-card">
          <div class="field"><label>${st.mode === 'set' ? 'Сколько есть на самом деле' : 'Количество'}, ${i.unit}</label><input name="qty" inputmode="decimal" data-enter="apply" ${st.mode === 'set' ? h`placeholder="${fnum(lv.q)}"` : ''}></div>
          ${st.mode === 'in' && S.can('finance') && S.mod('expenses') ? h`<div class="field"><label>Сумма закупки, ₽ (необязательно)</label><input name="sum" inputmode="decimal"><small>Попадёт в расходы и поможет считать себестоимость по реальным ценам</small></div>` : ''}
          ${st.mode === 'waste' ? h`<div class="chips wrap">${['Брак', 'Пролив', 'Угощение', 'Просрочка', 'Проба'].map((r) => h`<button class="chip ${st.reason === r ? 'on' : ''}" data-a="reason" data-v="${r}">${r}</button>`)}</div>` : ''}
          <div class="field"><label>Комментарий</label><input name="note" value="${st.mode === 'waste' ? st.reason || '' : ''}" placeholder="необязательно"></div>
          <button class="btn big full" data-a="apply" data-once>${st.mode === 'in' ? 'Записать приход' : st.mode === 'waste' ? 'Списать' : 'Сохранить остаток'}</button>
        </div>` : ''}
        ${canPrep ? h`<div class="card prep-card"><div><b>Заготовка</b><div class="sub">1 партия = ${fqty(i.prep.yield, i.unit)} из: ${Object.entries(i.prep.use || {}).map(([k, q]) => ingName(S, k) + ' ' + fqty(q, (S.store.get('ingredients', k) || {}).unit)).join(', ')}</div></div>
          <div class="btns"><button class="btn sec" data-a="prep" data-v="1">Приготовить 1</button><button class="btn sec" data-a="prep" data-v="2">2 партии</button></div></div>` : ''}
        ${S.can('stockmanage') ? h`<div class="field inline"><label>Предупреждать, когда меньше</label><input value="${i.min || ''}" inputmode="decimal" placeholder="0" data-i="min"><span class="u">${i.unit}</span></div>` : ''}
        <div class="list-title">История</div>
        ${st.hist === null ? h`<div class="sub center"><span class="spin"></span></div>` : st.hist.length ? h`<div class="list">${st.hist.map((m) => h`<div class="row"><span class="main"><span class="t">${T[m.type] || m.type}${m.note && m.note !== T[m.type] ? ' · ' + m.note : ''}</span><span class="s">${fdt(m.ts)} · ${S.userName(m.by)}</span></span>
          <b class="end">${m.type === 'set' ? '= ' + fqty(m.qty, i.unit) : m.type === 'in' || (m.type === 'prep' && m.ing === id) ? '+' + fqty(m.qty, i.unit) : m.type === 'prep' ? '−' + fqty((m.use || {})[id] || 0, i.unit) : '−' + fqty(m.qty, i.unit)}</b>
          ${canUndo(S, m) ? h`<button class="hbtn" data-a="undo" data-id="${m.id}" aria-label="Отменить">${icon('undo')}</button>` : ''}</div>`)}</div>` : h`<p class="hint">Пока ничего. Продажи списываются автоматически и здесь не показываются.</p>`}`
    },
    actions: {
      mode: (el, sh) => { st.mode = st.mode === el.dataset.v ? '' : el.dataset.v; sh.update(); setTimeout(() => { const f = sh.find('[name=qty]'); if (f) f.focus() }, 50) },
      reason: (el, sh) => { st.reason = el.dataset.v; const n = sh.find('[name=note]'); if (n) n.value = st.reason; for (const b of el.parentNode.children) b.classList.toggle('on', b === el) },
      apply: async (el, sh) => {
        const raw = sh.val('qty')
        if (raw === '' || raw === undefined) return toast('Введите количество', { kind: 'err' })
        const qty = num(raw)
        if (qty < 0) return toast('Количество не может быть отрицательным', { kind: 'err' })
        const note = sh.val('note') || ''
        if (st.mode === 'in') { if (!qty) return toast('Введите количество', { kind: 'err' }); await stockIn(S, id, qty, { sum: num(sh.val('sum') || 0), note }) }
        else if (st.mode === 'waste') { if (!qty) return toast('Введите количество', { kind: 'err' }); await stockWaste(S, id, qty, note) }
        else await inventory(S, [{ ing: id, qty }], note || 'Пересчёт')
        haptic('success'); toast('Записано'); st.mode = ''; st.reason = ''; sh.update()
      },
      prep: async (el) => { await prepBatch(S, id, +el.dataset.v); haptic('success'); toast('Заготовка записана') },
      min: (el) => { clearTimeout(st.mt); st.mt = setTimeout(() => S.update('ingredients', id, { min: num(el.value) }), 600) },
      undo: async (el) => {
        const m = st.hist.find((x) => x.id === el.dataset.id)
        if (!m || !(await confirmDlg('Отменить запись?', 'Остаток пересчитается.', 'Отменить запись', true))) return
        await S.remove('moves', m.id, m); toast('Запись отменена')
      },
      edit: (el, sh) => { sh.close(); editIngSheet(S, id) },
    },
  })
  loadHist()
  return sh
}
function canUndo(S, m) { return S.can('stockmanage') || (S.can('stockedit') && m.by === S.me.id && m.day === dayKey()) }

/* ---------------- Инвентаризация всего склада ---------------- */
function inventorySheet(S) {
  const vals = {}
  const sh = sheet({
    title: 'Инвентаризация',
    tall: true,
    head: () => h`<button class="btn sm" data-a="save">Сохранить</button>`,
    render: () => {
      const list = ings(S)
      const gs = groups(S)
      return h`<p class="hint">Впишите, сколько есть на самом деле. Пустые строки не меняются. Разница будет видна сразу.</p>
        ${gs.map((g) => h`<div class="list-title">${g}</div><div class="list">${list.filter((i) => i.grp === g).map((i) => {
          const q = S.stock(i.id)
          return h`<div class="row inv-row"><span class="main"><span class="t">${i.name}</span><span class="s">сейчас ${fqty(q, i.unit)}<span class="inv-diff" data-for="${i.id}"></span></span></span>
            <input class="inv-in" inputmode="decimal" placeholder="${fnum(q)}" value="${vals[i.id] ?? ''}" data-i="v" data-id="${i.id}"><span class="u">${i.unit}</span></div>`
        })}</div>`)}`
    },
    actions: {
      v: (el, sh) => {
        const id = el.dataset.id
        if (el.value.trim() === '') delete vals[id]; else vals[id] = el.value
        const out = sh.find(`.inv-diff[data-for="${id}"]`)
        if (!out) return
        if (vals[id] === undefined) { out.textContent = ''; return }
        const d = r2(num(vals[id]) - S.stock(id)), i = S.store.get('ingredients', id)
        out.className = 'inv-diff ' + (Math.abs(d) < 1e-6 ? 'ok' : d < 0 ? 'bad' : 'warn')
        out.textContent = Math.abs(d) < 1e-6 ? ' · сходится' : (d > 0 ? ' · +' : ' · ') + fqty(d, i.unit)
      },
      save: async (el, sh) => {
        const entries = Object.entries(vals).map(([ing, v]) => ({ ing, qty: num(v) }))
        if (!entries.length) return toast('Ничего не введено', { kind: 'err' })
        if (!(await confirmDlg('Сохранить инвентаризацию?', `${entries.length} ${plural(entries.length, 'позиция', 'позиции', 'позиций')} получат новые остатки.`, 'Сохранить'))) return
        await inventory(S, entries)
        sh.close(); haptic('success'); toast('Инвентаризация сохранена')
      },
    },
  })
}

/* ---------------- Список закупки ---------------- */
function buySheet(S) {
  const st = { days: 7 }
  const text = () => {
    const list = shoppingList(S, st.days)
    return `Закупка ${S.settings.name} (на ${st.days} дн.):\n` + list.filter((x) => x.need > 0).map((x) => `• ${x.i.name} — ${fqty(x.need, x.i.unit)} (сейчас ${fqty(x.lv.q, x.i.unit)})`).join('\n')
  }
  sheet({
    title: 'Список закупки',
    tall: true,
    render: () => {
      const list = shoppingList(S, st.days)
      return h`<div class="seg">${[3, 7, 14].map((d) => h`<button class="${st.days === d ? 'on' : ''}" data-a="d" data-v="${d}">на ${d} дн.</button>`)}</div>
        <p class="hint">Количество посчитано по расходу за последнюю неделю.</p>
        ${list.length ? h`<div class="list">${list.map((x) => h`<div class="row"><span class="main"><span class="t">${x.i.name}</span><span class="s">сейчас ${fqty(x.lv.q, x.i.unit)} · ${daysTxt(x.lv, x.i.unit)}</span></span><b class="end">${x.need ? fqty(x.need, x.i.unit) : '—'}</b></div>`)}</div>
          <button class="btn big full" data-a="share">${icon('share')} Отправить список</button>` : h`<div class="empty">${icon('check')}<div>Всего хватает</div></div>`}`
    },
    actions: {
      d: (el, sh) => { st.days = +el.dataset.v; sh.update() },
      share: async () => { const r = await shareText('Закупка', text()); if (r === 'copied') toast('Список скопирован') },
    },
  })
}

/* ---------------- Новая / правка позиции ---------------- */
export function editIngSheet(S, id) {
  const src = id ? S.store.get('ingredients', id) : null
  const st = src ? JSON.parse(JSON.stringify(src)) : { name: '', unit: 'г', grp: '', min: 0, prep: null }
  st.prep = st.prep || null
  const allIngs = ings(S).filter((i) => i.id !== id)
  sheet({
    title: id ? 'Изменить позицию' : 'Новая позиция',
    tall: true,
    head: () => h`<button class="btn sm" data-a="save">Сохранить</button>`,
    render: () => h`
      <div class="field"><label>Название</label><input value="${st.name}" data-i="f" data-k="name" maxlength="80" placeholder="Например, Сироп солёная карамель"></div>
      <div class="field"><label>Группа</label><input value="${st.grp}" data-i="f" data-k="grp" list="grps" placeholder="Сиропы, Расходники…"><datalist id="grps">${[...new Set([...groups(S), ...GROUP_HINT])].map((g) => h`<option value="${g}">`)}</datalist></div>
      <div class="field"><label>Единица</label><div class="seg">${UNITS.map((u) => h`<button class="${st.unit === u ? 'on' : ''}" data-a="unit" data-v="${u}">${u}</button>`)}</div></div>
      <div class="field"><label>Предупреждать, когда меньше</label><input value="${st.min || ''}" inputmode="decimal" data-i="f" data-k="min"></div>
      ${!id ? h`<div class="field"><label>Сколько есть сейчас</label><input name="start" inputmode="decimal" placeholder="0"></div>` : ''}
      ${S.mod('prep') ? h`<div class="list-title">Заготовка</div>
        <label class="row switch-row card-row"><span class="main"><span class="t">Это заготовка</span><span class="s">Готовится из других позиций склада</span></span><input type="checkbox" class="switch" data-i="isPrep" ${st.prep ? 'checked' : ''}></label>
        ${st.prep ? h`<div class="card">
          <div class="field"><label>Одна партия даёт, ${st.unit}</label><input value="${st.prep.yield || ''}" inputmode="decimal" data-i="py"></div>
          <div class="sub-title">Из чего (на одну партию)</div>
          <div class="recipe">${Object.entries(st.prep.use || {}).map(([k, q]) => h`<div class="rec-row"><span>${ingName(S, k)}</span><input value="${q}" inputmode="decimal" data-i="pq" data-id="${k}"><span class="u">${(S.store.get('ingredients', k) || {}).unit || ''}</span><button class="hbtn" data-a="pdel" data-id="${k}">${icon('x')}</button></div>`)}</div>
          <select class="add-sel" data-i="padd"><option value="">+ добавить</option>${allIngs.map((i) => h`<option value="${i.id}">${i.name} (${i.unit})</option>`)}</select>
        </div>` : ''}` : ''}
      ${id ? h`<button class="btn ghost full danger-t" data-a="del">Удалить позицию</button>` : ''}`,
    actions: {
      f: (el) => { st[el.dataset.k] = el.dataset.k === 'min' ? num(el.value) : el.value },
      unit: (el, sh) => { st.unit = el.dataset.v; sh.update() },
      isPrep: (el, sh) => { st.prep = el.checked ? { yield: 0, use: {} } : null; sh.update() },
      py: (el) => { st.prep.yield = num(el.value) },
      pq: (el) => { st.prep.use[el.dataset.id] = num(el.value) },
      padd: (el, sh) => { if (!el.value) return; st.prep.use[el.value] = st.prep.use[el.value] || 0; sh.update() },
      pdel: (el, sh) => { delete st.prep.use[el.dataset.id]; sh.update() },
      del: async (el, sh) => {
        const used = S.store.all('products').filter((p) => p.sizes.some((z) => (z.r && z.r[id] != null) || (z.pk && z.pk[id] != null)))
        if (!(await confirmDlg('Удалить «' + st.name + '»?', used.length ? 'Позиция есть в тех. картах: ' + used.map((p) => p.name).join(', ') + '. Уберите её оттуда, иначе списание будет «в никуда».' : '', 'Удалить', true))) return
        await S.remove('ingredients', id); sh.close(); toast('Позиция удалена')
      },
      save: async (el, sh) => {
        st.name = (st.name || '').trim(); st.grp = (st.grp || '').trim() || 'Прочее'
        if (!st.name) return toast('Введите название', { kind: 'err' })
        if (st.prep) { for (const k in st.prep.use) if (!(num(st.prep.use[k]) > 0)) delete st.prep.use[k]; if (!(st.prep.yield > 0)) return toast('Укажите, сколько даёт одна партия', { kind: 'err' }) }
        const data = { name: st.name, unit: st.unit, grp: st.grp, min: num(st.min), prep: st.prep }
        if (id) await S.update('ingredients', id, data)
        else {
          const rec = await S.create('ingredients', Object.assign({ id: uid(), sort: ings(S).length }, data))
          const start = num(sh.val('start'))
          if (start) await inventory(S, [{ ing: rec.id, qty: start }], 'Начальный остаток')
        }
        sh.close(); haptic('success'); toast('Сохранено')
      },
    },
  })
}
