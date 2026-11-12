// Гости: база тех, кто заказывал онлайн или копит штампы на кассе. История, любимые напитки, карта, заметки.
import { h } from '../ui/dom.js'
import { icon } from '../ui/icons.js'
import { sheet, toast, haptic, confirmDlg } from '../ui/ui.js'
import { rub, ago, fdate, fdt, plural, initials, colorFor, num } from '../core/util.js'
import { ORDER_ST } from '../core/model.js'

const visible = (S) => S.store.all('customers').filter((g) => !g.deleted)
const favList = (S, g, n = 3) => Object.entries(g.fav || {}).sort((a, b) => b[1] - a[1]).slice(0, n)
  .map(([p, q]) => { const pr = S.store.get('products', p); return pr ? { name: pr.name, q } : null }).filter(Boolean)

export function stamps(S, g, big) {
  if (!S.mod('loyalty')) return ''
  const every = num(S.settings.loyalty.every) || 7
  const st = Math.min(every, num(g.st))
  return h`<div class="stamps ${big ? 'big' : ''}" style="${every <= 8 ? 'grid-template-columns:repeat(' + every + ',1fr)' : ''}">${Array.from({ length: every }, (_, i) => h`<i class="${i < st ? 'on' : ''} ${i === every - 1 ? 'gift' : ''}">${i === every - 1 ? icon('gift') : icon('cup')}</i>`)}</div>`
}

export default {
  id: 'guests',
  title: 'Гости',
  deps: ['customers', 'orders'],

  render(S, V) {
    V.sort = V.sort || 'recent'
    const q = (V.q || '').trim().toLowerCase()
    let list = visible(S)
    const total = list.length
    if (q) list = list.filter((g) => (g.name || '').toLowerCase().includes(q) || String(g.no) === q.replace(/\D/g, ''))
    if (V.sort === 'recent') list = list.slice().sort((a, b) => (b.last || b.created || 0) > (a.last || a.created || 0) ? 1 : -1)
    else if (V.sort === 'top') list = list.slice().sort((a, b) => (b.n || 0) - (a.n || 0) || (b.sum || 0) - (a.sum || 0))
    else list = list.slice().sort((a, b) => (a.name || '').localeCompare(b.name || ''))
    const month = Date.now() - 30 * 86400000
    const active = visible(S).filter((g) => (g.last || 0) > month).length
    return h`<div class="pad">
      <div class="kpis"><div class="kpi"><div class="k">Всего гостей</div><div class="v">${total}</div></div>
        <div class="kpi"><div class="k">Заходили за 30 дней</div><div class="v">${active}</div></div></div>
      <div class="search-bar inline"><span class="search-ic">${icon('search')}</span><input type="search" placeholder="Имя или номер гостя" value="${V.q || ''}" data-i="q"></div>
      <div class="chips wrap">${[['recent', 'Недавние'], ['top', 'Постоянные'], ['abc', 'По имени']].map(([k, t]) => h`<button class="chip ${V.sort === k ? 'on' : ''}" data-a="sort" data-v="${k}">${t}</button>`)}</div>
      ${list.length ? h`<div class="list">${list.slice(0, 300).map((g) => h`<button class="row nav" data-a="open" data-id="${g.id}">
          <span class="ava" style="background:${colorFor(g.name || g.id)}">${initials(g.name || '?')}</span>
          <span class="main"><span class="t">${g.name || 'Гость'}${g.blocked ? h` <span class="tag bad">заблокирован</span>` : ''}</span>
          <span class="s">№ ${g.no} · ${g.n ? g.n + ' ' + plural(g.n, 'покупка', 'покупки', 'покупок') + ' · ' + rub(g.sum) : 'ещё не покупал'}${g.free ? ' · подарков: ' + g.free : ''}</span></span>
          <span class="sub">${g.last ? ago(g.last) : ''}</span>${icon('right', 'chev')}</button>`)}</div>`
        : h`<div class="empty">${icon('heart')}<div>${q ? 'Никого не нашли' : 'Гостей пока нет'}</div><div class="sub">Гости появляются, когда заказывают онлайн. Номер гостя можно назвать на кассе — покупка добавится в его карту.</div></div>`}
    </div>`
  },

  actions: {
    q: (el, S, V) => {
      V.q = el.value
      clearTimeout(V.t)
      V.t = setTimeout(() => {
        const pos = el.selectionStart
        window.App.render('guests')
        const inp = document.querySelector('.view.on .search-bar input')
        if (inp) { inp.focus(); try { inp.setSelectionRange(pos, pos) } catch (_) {} }
      }, 150)
    },
    sort: (el, S, V) => { V.sort = el.dataset.v; haptic(); window.App.refresh() },
    open: (el, S) => guestSheet(S, el.dataset.id),
  },
}

export function guestSheet(S, id) {
  const off = window.App.watch((c) => { if (c.has('customers') || c.has('orders')) sh.update() })
  const st = { note: null }
  const sh = sheet({
    title: () => { const g = S.guest(id); return g ? g.name || 'Гость' : 'Гость' },
    tall: true,
    onClose: off,
    render: () => {
      const g = S.guest(id)
      if (!g || g.deleted) return h`<div class="empty">${icon('person')}<div>Гость удалил свой профиль</div></div>`
      const orders = S.orders().filter((o) => o.cust === id).sort((a, b) => b.ts - a.ts)
      const fav = favList(S, g, 5)
      const avg = g.n ? g.sum / g.n : 0
      const every = num(S.settings.loyalty.every) || 7
      if (st.note === null) st.note = g.note || ''
      return h`
        <div class="me-card"><div class="ava lg" style="background:${colorFor(g.name || g.id)}">${initials(g.name || '?')}</div>
          <div class="grow"><div class="me-name">${g.name || 'Гость'}</div><div class="sub">Номер гостя <b>${g.no}</b>${g.first ? ' · с ' + fdate(g.first) : g.created ? ' · с ' + fdate(new Date(g.created.replace(' ', 'T')).getTime() || Date.now()) : ''}</div></div></div>
        <div class="kpis three">
          <div class="kpi"><div class="k">Покупок</div><div class="v">${g.n || 0}</div></div>
          <div class="kpi"><div class="k">Потратил</div><div class="v">${rub(g.sum || 0)}</div></div>
          <div class="kpi"><div class="k">Средний чек</div><div class="v">${rub(avg)}</div></div>
        </div>
        ${S.mod('loyalty') ? h`<div class="card"><div class="row-flex"><b>Карта гостя</b><span class="sub">${g.st || 0} из ${every}${g.free ? ' · подарков: ' + g.free : ''}</span></div>${stamps(S, g, true)}</div>` : ''}
        <div class="list">
          <div class="row"><span class="main"><span class="t">Последний визит</span></span><span class="end">${g.last ? fdt(g.last) : '—'}</span></div>
          <div class="row"><span class="main"><span class="t">Напитков всего</span></span><span class="end">${g.cups || 0}</span></div>
          ${g.nc ? h`<div class="row"><span class="main"><span class="t">Отменял сам</span></span><span class="end">${g.nc}</span></div>` : ''}
          ${g.ns ? h`<div class="row"><span class="main"><span class="t warn-t">Не забрал заказ</span></span><span class="end warn-t">${g.ns}</span></div>` : ''}
        </div>
        ${fav.length ? h`<div class="list-title">Любимое</div><div class="list">${fav.map((f) => h`<div class="row"><span class="main"><span class="t">${f.name}</span></span><span class="end">${f.q} ${plural(f.q, 'раз', 'раза', 'раз')}</span></div>`)}</div>` : ''}
        ${S.can('clients') ? h`<div class="list-title">Заметка для команды</div>
          <div class="field"><textarea rows="2" data-i="note" maxlength="300" placeholder="Например: любит погорячее, без сахара">${st.note}</textarea></div>
          <button class="btn sec full" data-a="saveNote">Сохранить заметку</button>` : g.note ? h`<div class="card">${g.note}</div>` : ''}
        ${orders.length ? h`<div class="list-title">Онлайн-заказы</div><div class="list">${orders.slice(0, 20).map((o) => h`<div class="row"><span class="main"><span class="t">№ ${o.num} · ${rub(o.sum)}</span>
          <span class="s">${fdt(o.ts)} · ${(o.items || []).map((i) => i.n + (i.q > 1 ? ' ×' + i.q : '')).join(', ')}</span>${o.status === 'cancelled' && o.why ? h`<span class="s">${o.why}</span>` : ''}</span>
          <span class="tag ${(ORDER_ST[o.status] || {}).cls || ''}">${(ORDER_ST[o.status] || {}).t || o.status}</span></div>`)}</div>` : ''}
        ${S.can('clients') ? h`<button class="btn ghost full ${g.blocked ? '' : 'danger-t'}" data-a="block">${g.blocked ? 'Разблокировать' : 'Заблокировать онлайн-заказы'}</button>` : ''}`
    },
    actions: {
      note: (el) => { st.note = el.value },
      saveNote: async () => { await S.update('customers', id, { note: (st.note || '').trim() }); haptic('success'); toast('Заметка сохранена') },
      block: async (el, sh) => {
        const g = S.guest(id)
        if (!g) return
        if (!g.blocked && !(await confirmDlg('Заблокировать?', 'Гость не сможет оформлять онлайн-заказы (например, если делал ложные заказы).', 'Заблокировать', true))) return
        await S.update('customers', id, { blocked: !g.blocked }); toast(g.blocked ? 'Разблокирован' : 'Заблокирован')
      },
    },
  })
  return sh
}
