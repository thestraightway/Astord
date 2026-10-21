// Меню и тех. карты: просмотр рецептур, себестоимость и фудкост, стоп-лист, редактор напитков.
import { h } from '../ui/dom.js'
import { icon } from '../ui/icons.js'
import { sheet, toast, haptic, confirmDlg } from '../ui/ui.js'
import { rub, num, r2, fqty, uid, clone } from '../core/util.js'
import { products, categories, sizeOf, ingName, ingUnit, syrups, setCosts, calcCost } from '../core/model.js'

const SYR = '@syrup'
const fcCls = (x) => (x <= 30 ? 'good' : x <= 40 ? 'warn' : 'bad')
const fcTag = (cost, price) => { if (!price) return ''; const x = Math.round((cost / price) * 100); return h`<span class="tag ${fcCls(x)}">${x}%</span>` }

export default {
  id: 'menu',
  title: 'Меню',
  deps: ['products', 'costs', 'ingredients', 'expenses'],

  head(S, V) {
    return h`${S.can('menuedit') ? h`<button class="hbtn" data-a="order" aria-label="Порядок">${icon('list')}</button><button class="hbtn" data-a="new" aria-label="Новый напиток">${icon('plus')}</button>` : ''}`
  },

  render(S, V) {
    const q = (V.q || '').trim().toLowerCase()
    const all = products(S)
    const list = q ? all.filter((p) => p.name.toLowerCase().includes(q) || p.cat.toLowerCase().includes(q)) : all
    const cats = []
    for (const p of list) if (!cats.includes(p.cat)) cats.push(p.cat)
    const fin = S.fin
    const stopN = all.filter((p) => p.stop).length
    return h`<div class="pad">
      <div class="search-bar inline"><span class="search-ic">${icon('search')}</span><input type="search" placeholder="Поиск по меню" value="${V.q || ''}" data-i="q"></div>
      ${V.order ? h`<div class="banner info">${icon('list')}<span>Меняйте порядок стрелками — так же напитки будут стоять на кассе.</span><button class="btn sm" data-a="order">Готово</button></div>` : ''}
      ${fin && !V.order ? h`<p class="hint">Процент — доля себестоимости в цене: <span class="tag good">до 30%</span> <span class="tag warn">30–40%</span> <span class="tag bad">выше 40%</span></p>` : ''}
      ${stopN && S.mod('stoplist') && !q ? h`<p class="hint">${icon('stop')} На стопе: ${all.filter((p) => p.stop).map((p) => p.name).join(', ')}</p>` : ''}
      ${cats.map((c) => h`<div class="list-title">${c}</div><div class="list">${list.filter((p) => p.cat === c).map((p) => row(S, V, p, fin))}</div>`)}
      ${!list.length ? h`<div class="empty">${icon('book')}<div>${q ? 'Ничего не найдено' : 'Меню пустое'}</div>${S.can('menuedit') && !q ? h`<button class="btn" data-a="new">Добавить напиток</button>` : ''}</div>` : ''}
    </div>`
  },

  actions: {
    q: (el, S, V) => {
      V.q = el.value
      clearTimeout(V.t)
      V.t = setTimeout(() => {
        const pos = el.selectionStart
        window.App.render('menu')
        const inp = document.querySelector('.view.on .search-bar input')
        if (inp) { inp.focus(); try { inp.setSelectionRange(pos, pos) } catch (_) {} }
      }, 120)
    },
    open: (el, S) => techSheet(S, el.dataset.id),
    new: (el, S) => editSheet(S, null),
    order: (el, S, V) => { V.order = !V.order; window.App.refresh() },
    up: (el, S) => move(S, el.dataset.id, -1),
    down: (el, S) => move(S, el.dataset.id, 1),
  },
}

function row(S, V, p, fin) {
  const sizes = p.sizes.map((z) => (z.l ? z.l + ' — ' : '') + rub(z.price)).join(' · ')
  if (V.order) {
    return h`<div class="row"><span class="main"><span class="t">${p.name}</span></span>
      <button class="hbtn" data-a="up" data-id="${p.id}">${icon('left', 'rot90')}</button><button class="hbtn" data-a="down" data-id="${p.id}">${icon('left', 'rot-90')}</button></div>`
  }
  return h`<button class="row nav" data-a="open" data-id="${p.id}">
    <span class="main"><span class="t">${p.name}${p.stop ? h` <span class="tag bad">стоп</span>` : ''}</span><span class="s">${sizes}</span></span>
    ${fin ? h`<span class="end tags">${p.sizes.map((z) => fcTag(S.costAt(p.id, z.k), z.price))}</span>` : ''}
    ${icon('right', 'chev')}</button>`
}

async function move(S, id, dir) {
  const list = products(S)
  const i = list.findIndex((p) => p.id === id), j = i + dir
  if (i < 0 || j < 0 || j >= list.length) return
  // нормализуем порядок и меняем соседей местами
  const order = list.map((p) => p.id)
  ;[order[i], order[j]] = [order[j], order[i]]
  const changes = []
  order.forEach((pid, n) => { const p = S.store.get('products', pid); if ((p.sort || 0) !== n) changes.push([pid, n]) })
  for (const [pid, n] of changes) await S.update('products', pid, { sort: n })
  haptic()
}

/* ---------------- Просмотр тех. карты ---------------- */
export function techSheet(S, pid) {
  const state = { k: null }
  const off = window.App.watch((c) => { if (c.has('products') || c.has('costs')) sh.update() })
  const sh = sheet({
    title: () => { const p = S.store.get('products', pid); return p ? p.name : '' },
    tall: true,
    onClose: off,
    head: () => (S.can('menuedit') ? h`<button class="hbtn" data-a="edit">${icon('edit')}</button>` : ''),
    render: () => {
      const p = S.store.get('products', pid)
      if (!p || p.deleted) return h`<div class="empty">Напиток удалён</div>`
      if (!state.k || !sizeOf(p, state.k)) state.k = p.sizes[0] && p.sizes[0].k
      const z = sizeOf(p, state.k)
      const cost = S.costAt(p.id, z.k)
      const est = (S.costRec(p.id) || {}).est || {}
      const calc = S.fin ? calcCost(S, p, z.k) : null
      return h`
        <div class="sub">${p.cat}</div>
        ${p.sizes.length > 1 ? h`<div class="seg">${p.sizes.map((x) => h`<button class="${x.k === z.k ? 'on' : ''}" data-a="sz" data-k="${x.k}">${x.l || 'Стандарт'}</button>`)}</div>` : ''}
        <div class="kpis three">
          <div class="kpi"><div class="k">Цена</div><div class="v">${rub(z.price)}</div></div>
          ${S.fin ? h`<div class="kpi"><div class="k">Себестоимость${est[z.k] ? ' ≈' : ''}</div><div class="v">${rub(cost)}</div></div>
          <div class="kpi"><div class="k">Фудкост</div><div class="v">${fcTag(cost, z.price) || '—'}</div></div>` : ''}
        </div>
        ${calc && !calc.missing.length && Math.abs(calc.cost - cost) >= 1 ? h`<div class="banner info">${icon('spark')}<span>По закупочным ценам себестоимость <b>${rub(calc.cost)}</b> (указано ${rub(cost)})</span>${S.can('menuedit') ? h`<button class="btn sm" data-a="useCalc" data-v="${calc.cost}">Применить</button>` : ''}</div>` : ''}
        <div class="list-title">Рецептура на 1 порцию</div>
        <div class="list">${Object.keys(z.r || {}).length ? Object.entries(z.r).map(([id, q]) => h`<div class="row"><span class="main"><span class="t">${ingName(S, id)}</span></span><b class="end">${fqty(q, ingUnit(S, id))}</b></div>`) : h`<div class="row"><span class="main"><span class="s">Ингредиенты не указаны — со склада ничего не списывается</span></span></div>`}
        ${p.syr ? h`<div class="row"><span class="main"><span class="t">Сироп по желанию гостя</span></span><b class="end">${S.settings.syrupMl} мл</b></div>` : ''}</div>
        ${S.mod('togo') && Object.keys(z.pk || {}).length ? h`<div class="list-title">С собой</div><div class="list">${Object.entries(z.pk).map(([id, q]) => h`<div class="row"><span class="main"><span class="t">${ingName(S, id)}</span></span><b class="end">${fqty(q, ingUnit(S, id))}</b></div>`)}</div>` : ''}
        ${p.tech ? h`<div class="list-title">Как готовить</div><div class="card tech">${p.tech}</div>` : ''}
        ${S.mod('stoplist') && S.can('stoplist') ? h`<label class="row switch-row card-row"><span class="main"><span class="t">На стопе</span><span class="s">Нет в наличии — на кассе напиток будет серым</span></span><input type="checkbox" class="switch" data-i="stop" ${p.stop ? 'checked' : ''}></label>` : ''}`
    },
    actions: {
      sz: (el, sh) => { state.k = el.dataset.k; sh.update() },
      edit: (el, sh) => { sh.close(); editSheet(S, pid) },
      stop: async (el) => { await S.update('products', pid, { stop: el.checked }); haptic(); toast(el.checked ? 'Поставлено на стоп' : 'Снято со стопа') },
      useCalc: async (el, sh) => {
        const rec = S.costRec(pid) || { c: {}, est: {} }
        const c = Object.assign({}, rec.c, { [state.k]: r2(num(el.dataset.v)) })
        const est = Object.assign({}, rec.est || {}); delete est[state.k]
        await setCosts(S, pid, c, est); toast('Себестоимость обновлена')
      },
    },
  })
  return sh
}

/* ---------------- Редактор напитка ---------------- */
export function editSheet(S, pid) {
  const src = pid ? S.store.get('products', pid) : null
  const p = src ? clone(src) : { id: uid(), name: '', cat: categories(S)[0] || 'Кофе', sizes: [{ k: 'a', l: '0,3', price: 0, r: {}, pk: {} }], tech: '', syr: false, stop: false, sort: products(S).length }
  const costRec = pid ? S.costRec(pid) : null
  const costs = Object.assign({}, (costRec && costRec.c) || {})
  const est = Object.assign({}, (costRec && costRec.est) || {})
  const ings = S.store.all('ingredients').slice().sort((a, b) => (a.grp || '').localeCompare(b.grp || '') || (a.sort || 0) - (b.sort || 0))
  const groups = [...new Set(ings.map((i) => i.grp))]
  const ingOptions = (withSyr) => h`<option value="">+ добавить</option>${withSyr ? h`<option value="${SYR}">Сироп на выбор гостя (мл)</option>` : ''}${groups.map((g) => h`<optgroup label="${g}">${ings.filter((i) => i.grp === g).map((i) => h`<option value="${i.id}">${i.name} (${i.unit})</option>`)}</optgroup>`)}`
  const nextKey = () => 'abcdefghijklmnop'.split('').find((k) => !p.sizes.some((z) => z.k === k)) || uid(3)

  const sh = sheet({
    title: pid ? 'Изменить напиток' : 'Новый напиток',
    tall: true,
    head: () => h`<button class="btn sm" data-a="save">Сохранить</button>`,
    render: () => h`
      <div class="field"><label>Название</label><input value="${p.name}" data-i="f" data-k="name" maxlength="80" placeholder="Например, Раф фисташковый"></div>
      <div class="field"><label>Раздел меню</label><input value="${p.cat}" data-i="f" data-k="cat" list="cats" maxlength="60"><datalist id="cats">${categories(S).map((c) => h`<option value="${c}">`)}</datalist></div>
      ${p.sizes.map((z, si) => h`<div class="card size-card">
        <div class="two">
          <div class="field"><label>Размер</label><input value="${z.l}" data-i="z" data-si="${si}" data-k="l" placeholder="0,3 или пусто"></div>
          <div class="field"><label>Цена, ₽</label><input value="${z.price || ''}" inputmode="decimal" data-i="z" data-si="${si}" data-k="price"></div>
        </div>
        ${S.fin ? h`<div class="field"><label>Себестоимость, ₽ ${est[z.k] ? '(оценка)' : ''}</label><input value="${costs[z.k] ?? ''}" inputmode="decimal" data-i="cost" data-k="${z.k}"></div>` : ''}
        <div class="sub-title">Списание со склада на 1 порцию</div>
        <div class="recipe">${Object.entries(z.r || {}).map(([id, q]) => h`<div class="rec-row"><span>${ingName(S, id)}</span><input value="${q}" inputmode="decimal" data-i="rq" data-si="${si}" data-f="r" data-id="${id}"><span class="u">${ingUnit(S, id)}</span><button class="hbtn" data-a="rdel" data-si="${si}" data-f="r" data-id="${id}">${icon('x')}</button></div>`)}</div>
        <select class="add-sel" data-i="radd" data-si="${si}" data-f="r">${ingOptions(true)}</select>
        ${S.mod('togo') ? h`<div class="sub-title">Упаковка «с собой»</div>
        <div class="recipe">${Object.entries(z.pk || {}).map(([id, q]) => h`<div class="rec-row"><span>${ingName(S, id)}</span><input value="${q}" inputmode="decimal" data-i="rq" data-si="${si}" data-f="pk" data-id="${id}"><span class="u">${ingUnit(S, id)}</span><button class="hbtn" data-a="rdel" data-si="${si}" data-f="pk" data-id="${id}">${icon('x')}</button></div>`)}</div>
        <select class="add-sel" data-i="radd" data-si="${si}" data-f="pk">${ingOptions(false)}</select>` : ''}
        ${p.sizes.length > 1 ? h`<button class="btn ghost sm danger-t" data-a="zdel" data-si="${si}">Удалить размер</button>` : ''}
      </div>`)}
      <button class="btn sec full" data-a="zadd">${icon('plus')} Добавить размер</button>
      <label class="row switch-row card-row"><span class="main"><span class="t">Сироп по желанию</span><span class="s">На кассе спросить сироп (+${S.settings.syrupMl} мл, без доплаты)</span></span><input type="checkbox" class="switch" data-i="syr" ${p.syr ? 'checked' : ''}></label>
      <div class="field"><label>Как готовить</label><textarea data-i="f" data-k="tech" rows="6" placeholder="Технология приготовления">${p.tech}</textarea></div>
      ${pid ? h`<button class="btn ghost full danger-t" data-a="del">Удалить напиток из меню</button>` : ''}`,
    actions: {
      f: (el) => { p[el.dataset.k] = el.value },
      z: (el) => { const z = p.sizes[+el.dataset.si]; z[el.dataset.k] = el.dataset.k === 'price' ? num(el.value) : el.value.trim() },
      cost: (el) => { costs[el.dataset.k] = num(el.value); delete est[el.dataset.k] },
      rq: (el) => { const z = p.sizes[+el.dataset.si]; z[el.dataset.f][el.dataset.id] = num(el.value) },
      radd: (el, sh) => { if (!el.value) return; const z = p.sizes[+el.dataset.si]; z[el.dataset.f] = z[el.dataset.f] || {}; if (z[el.dataset.f][el.value] == null) z[el.dataset.f][el.value] = el.dataset.f === 'pk' ? 1 : 0; sh.update(); setTimeout(() => { const inp = sh.el.querySelector(`[data-si="${el.dataset.si}"][data-f="${el.dataset.f}"][data-id="${el.value}"]`); if (inp) { inp.focus(); inp.select() } }, 30) },
      rdel: (el, sh) => { delete p.sizes[+el.dataset.si][el.dataset.f][el.dataset.id]; sh.update() },
      zadd: (el, sh) => { const k = nextKey(); const last = p.sizes[p.sizes.length - 1]; p.sizes.push({ k, l: '', price: 0, r: clone(last ? last.r : {}), pk: clone(last ? last.pk : {}) }); sh.update() },
      zdel: (el, sh) => { p.sizes.splice(+el.dataset.si, 1); sh.update() },
      syr: (el) => { p.syr = el.checked },
      del: async (el, sh) => {
        if (!(await confirmDlg('Удалить «' + p.name + '»?', 'Из меню и с кассы. Старые продажи останутся в отчётах.', 'Удалить', true))) return
        await S.remove('products', pid); sh.close(); toast('Напиток удалён')
      },
      save: async (el, sh) => {
        p.name = p.name.trim(); p.cat = (p.cat || '').trim() || 'Прочее'
        if (!p.name) return toast('Введите название', { kind: 'err' })
        if (p.sizes.some((z) => !(z.price > 0))) return toast('Укажите цену для каждого размера', { kind: 'err' })
        for (const z of p.sizes) { for (const f of ['r', 'pk']) for (const k in z[f] || {}) if (!(num(z[f][k]) > 0)) delete z[f][k] }
        const data = { name: p.name, cat: p.cat, sizes: p.sizes, tech: p.tech, syr: !!p.syr }
        if (pid) {
          const changed = {}
          for (const k in data) if (JSON.stringify(data[k]) !== JSON.stringify(src[k])) changed[k] = data[k]
          if (Object.keys(changed).length) await S.update('products', pid, changed)
        } else await S.create('products', Object.assign({ id: p.id, stop: false, sort: p.sort }, data))
        if (S.fin) {
          const c = {}
          for (const z of p.sizes) c[z.k] = r2(num(costs[z.k]))
          const e = {}
          for (const z of p.sizes) if (est[z.k]) e[z.k] = true
          await setCosts(S, p.id, c, e)
        }
        sh.close(); haptic('success'); toast(pid ? 'Сохранено' : 'Напиток добавлен в меню')
      },
    },
  })
  return sh
}
export { syrups }
