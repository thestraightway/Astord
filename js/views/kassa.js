// Касса: быстрый выбор напитков, корзина, оплата, сдача, скидка, «с собой», отложенные чеки.
import { h, $ } from '../ui/dom.js'
import { icon } from '../ui/icons.js'
import { sheet, toast, haptic, flashDone, promptDlg, confirmDlg } from '../ui/ui.js'
import { rub, num, r2, uid, dayKey } from '../core/util.js'
import { payTitle } from '../core/perms.js'
import { products, categories, sizeOf, needsSyrup, syrups, syrShort, sell, currentShift, outOfStock, cartLine, giftValue, guestLine } from '../core/model.js'
import { techSheet } from './menu.js'
import { shiftOpenSheet } from './shift.js'

const parkKey = (S) => 'astord.park.' + S.acc.key
function loadPark(S) { try { return JSON.parse(localStorage.getItem(parkKey(S))) || [] } catch (_) { return [] } }
function savePark(S, list) { try { localStorage.setItem(parkKey(S), JSON.stringify(list)) } catch (_) {} }

function init(S, V) {
  if (V.ready) return
  V.ready = true
  V.cart = V.cart || []
  V.cat = V.cat || 'all'
  V.togo = false
  V.pay = S.prefs.pay || S.settings.pay[1] || 'card'
  V.disc = 0
  V.got = ''
  V.q = ''
  V.guest = ''
  V.gift = 0
}
// карта гостя на кассе: нужен модуль и доступ к базе гостей
const canGuest = (S) => !S.solo && S.mod('loyalty') && (S.can('orders') || S.can('clients'))

function popular(S) {
  const from = dayKey(Date.now() - 14 * 86400000)
  const all = S.store.all('sales')
  if (popular.cache && popular.cache.n === all.length) return popular.cache.ids
  const cnt = new Map()
  for (const s of all) { if (s.day < from) continue; for (const i of s.items) cnt.set(i.p, (cnt.get(i.p) || 0) + num(i.q)) }
  const ids = [...cnt.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map((x) => x[0]).filter((id) => S.store.get('products', id))
  popular.cache = { n: all.length, ids }
  return ids
}

const cartCount = (V) => V.cart.reduce((s, c) => s + c.q, 0)
const cartSub = (S, V) => V.cart.reduce((s, c) => { const z = sizeOf(S.store.get('products', c.p), c.k); return s + (z ? z.price * c.q : 0) }, 0)
const cartTotal = (S, V) => Math.max(0, r2(cartSub(S, V) - (V.disc || 0)))
const qtyInCart = (V, pid) => V.cart.reduce((s, c) => s + (c.p === pid ? c.q : 0), 0)

function tile(S, V, p) {
  const prices = p.sizes.map((z) => z.price)
  const lo = Math.min(...prices), hi = Math.max(...prices)
  const sizes = p.sizes.map((z) => z.l).filter(Boolean).join(' / ')
  const stop = p.stop && S.mod('stoplist')
  const out = !stop && outOfStock(S, p)
  const q = qtyInCart(V, p.id)
  return h`<button class="tile ${stop ? 'stop' : ''} ${out ? 'low' : ''}" data-a="add" data-id="${p.id}" data-long="tech">
    <span class="tile-name">${p.name}</span>
    <span class="tile-foot"><span class="tile-price">${lo === hi ? rub(lo) : lo + '–' + rub(hi)}</span>${sizes ? h`<span class="tile-sz">${sizes}</span>` : ''}</span>
    ${stop ? h`<span class="tile-flag">стоп</span>` : out ? h`<span class="tile-flag warn">нет: ${out}</span>` : ''}
    <span class="tile-q ${q ? 'on' : ''}">${q || ''}</span>
  </button>`
}

export default {
  id: 'kassa',
  title: 'Касса',
  deps: ['products', 'stock', 'ingredients', 'shifts', 'sales', 'orders'],

  head(S, V) {
    return h`<button class="hbtn" data-a="search" aria-label="Поиск">${icon('search')}</button>`
  },

  render(S, V) {
    init(S, V)
    const cats = categories(S)
    const pop = popular(S)
    if (V.cat === 'top' && !pop.length) V.cat = 'all'
    if (V.cat !== 'all' && V.cat !== 'top' && !cats.includes(V.cat)) V.cat = 'all'
    let list = products(S)
    const q = (V.q || '').trim().toLowerCase()
    if (q) list = list.filter((p) => p.name.toLowerCase().includes(q) || p.cat.toLowerCase().includes(q))
    else if (V.cat === 'top') list = pop.map((id) => S.store.get('products', id)).filter((p) => p && !p.deleted)
    else if (V.cat !== 'all') list = list.filter((p) => p.cat === V.cat)
    const sh = S.mod('shifts') ? currentShift(S) : null
    const parked = S.mod('park') ? loadPark(S) : []
    const newOrd = !S.solo && S.mod('orders') && S.can('orders') ? S.orders().filter((o) => o.status === 'new').length : 0
    return h`
      ${newOrd ? h`<button class="banner tap ord-banner" data-a="toOrders">${icon('bell')}<span><b>Новые онлайн-заказы: ${newOrd}</b><small>Нажмите, чтобы принять</small></span>${icon('right', 'chev')}</button>` : ''}
      ${S.mod('shifts') && !sh ? h`<button class="banner warn tap" data-a="openShift">${icon('clock')}<span><b>Смена не открыта</b><small>Откройте смену, чтобы считать наличные в кассе</small></span>${icon('right', 'chev')}</button>` : ''}
      ${V.searching ? h`<div class="search-bar"><input type="search" placeholder="Найти напиток" value="${V.q || ''}" data-i="q" autofocus><button class="hbtn" data-a="search">${icon('x')}</button></div>` : ''}
      ${q ? '' : h`<div class="chips sticky">
        ${parked.length ? h`<button class="chip accent" data-a="parked">${icon('pause')} Отложено ${parked.length}</button>` : ''}
        ${pop.length ? h`<button class="chip ${V.cat === 'top' ? 'on' : ''}" data-a="cat" data-c="top">${icon('star')} Часто</button>` : ''}
        <button class="chip ${V.cat === 'all' ? 'on' : ''}" data-a="cat" data-c="all">Все</button>
        ${cats.map((c) => h`<button class="chip ${V.cat === c ? 'on' : ''}" data-a="cat" data-c="${c}">${c}</button>`)}
      </div>`}
      <div class="tiles">${list.map((p) => tile(S, V, p))}</div>
      ${!list.length ? h`<div class="empty">${icon('search')}<div>${q ? 'Ничего не найдено' : 'В меню пока нет напитков'}</div>${!q && S.can('menuedit') ? h`<button class="btn sec" data-a="toMenu">Добавить в меню</button>` : ''}</div>` : ''}
      <div class="bar-space"></div>`
  },

  bar(S, V) {
    init(S, V)
    const n = cartCount(V)
    if (!n) return ''
    return h`<button class="cartbar-btn" data-a="cart"><span class="cb-n">${n}</span><span class="cb-t">${V.togo ? 'С собой · ' : ''}Чек</span><b>${rub(cartTotal(S, V))}</b>${icon('right')}</button>`
  },

  actions: {
    cat: (el, S, V) => { V.cat = el.dataset.c; window.App.refresh(); $('.view.on').scrollTop = 0 },
    search: (el, S, V) => { V.searching = !V.searching; if (!V.searching) V.q = ''; window.App.refresh() },
    q: (el, S, V) => {
      V.q = el.value
      clearTimeout(V.qt)
      V.qt = setTimeout(() => {
        const pos = el.selectionStart
        window.App.render('kassa')
        const inp = $('.view.on .search-bar input')
        if (inp) { inp.focus(); try { inp.setSelectionRange(pos, pos) } catch (_) {} }
      }, 120)
    },
    toMenu: () => window.App.go('menu'),
    toOrders: () => window.App.go('orders'),
    openShift: (el, S) => shiftOpenSheet(S),
    tech: (el, S) => { haptic(); techSheet(S, el.dataset.id) },

    add: (el, S, V) => {
      const p = S.store.get('products', el.dataset.id)
      if (!p) return
      if (p.stop && S.mod('stoplist')) { haptic('error'); return toast(p.name + ' — на стопе', { action: S.can('stoplist') ? { label: 'Снять', fn: () => S.update('products', p.id, { stop: false }) } : null }) }
      const askSyrup = S.mod('syrups') && needsSyrup(p) && syrups(S).length
      if (p.sizes.length === 1 && !askSyrup) return addItem(S, V, el, p.id, p.sizes[0].k, '')
      pickSheet(S, V, p, el)
    },
    cart: (el, S, V) => cartSheet(S, V),
    parked: (el, S, V) => parkedSheet(S, V),
  },
}

function addItem(S, V, tileEl, pid, k, sy, q = 1) {
  const key = pid + '|' + k + '|' + (sy || '')
  const c = V.cart.find((x) => x.key === key)
  if (c) c.q += q; else V.cart.push({ key, p: pid, k, sy: sy || '', q })
  haptic()
  const t = tileEl || document.querySelector(`.view[data-view="kassa"] .tile[data-id="${pid}"]`)
  if (t) {
    const b = t.querySelector('.tile-q'); const n = qtyInCart(V, pid)
    if (b) { b.textContent = n; b.classList.add('on') }
    t.classList.remove('pop'); void t.offsetWidth; t.classList.add('pop')
  }
  window.App.updateBars()
  const bar = $('#cartbar .cartbar-btn'); if (bar) { bar.classList.remove('bump'); void bar.offsetWidth; bar.classList.add('bump') }
}

function pickSheet(S, V, p, tileEl) {
  const askSyrup = S.mod('syrups') && needsSyrup(p) && syrups(S).length
  const syrupForced = p.sizes.some((z) => z.r && z.r['@syrup'] != null)
  const multi = p.sizes.length > 1
  const state = { sy: syrupForced ? (syrups(S)[0] || {}).id || '' : '', q: 1 }
  // порядок: сначала (по желанию) сироп и количество, нажатие на размер — сразу в чек
  const sh = sheet({
    title: p.name,
    state,
    render: () => h`
      ${askSyrup ? h`<div class="list-title">Сироп</div><div class="chips wrap">
        ${!syrupForced ? h`<button class="chip ${!state.sy ? 'on' : ''}" data-a="sy" data-id="">Без сиропа</button>` : ''}
        ${syrups(S).map((i) => h`<button class="chip ${state.sy === i.id ? 'on' : ''} ${S.mod('stock') && S.stockRec(i.id).anchor > 0 && S.stock(i.id) <= 0 ? 'dim' : ''}" data-a="sy" data-id="${i.id}">${syrShort(S, i.id)}</button>`)}</div>` : ''}
      <div class="pick-row"><span class="sub">Количество</span><div class="stepper"><button data-a="qm">${icon('minus')}</button><b>${state.q}</b><button data-a="qp">${icon('plus')}</button></div></div>
      ${multi ? h`<div class="list-title">Размер — нажмите, чтобы добавить</div>
        <div class="sizes">${p.sizes.map((x) => h`<button class="size" data-a="size" data-k="${x.k}"><b>${x.l || 'Стандарт'}</b><span>${rub(x.price * state.q)}</span></button>`)}</div>`
        : h`<button class="btn big full" data-a="size" data-k="${p.sizes[0].k}">Добавить · ${rub(p.sizes[0].price * state.q)}</button>`}`,
    actions: {
      size: (el, sh) => { sh.close(); addItem(S, V, tileEl, p.id, el.dataset.k, state.sy, state.q) },
      sy: (el, sh) => { state.sy = el.dataset.id; haptic(); sh.update() },
      qm: (el, sh) => { state.q = Math.max(1, state.q - 1); sh.update() },
      qp: (el, sh) => { state.q++; haptic(); sh.update() },
    },
  })
  return sh
}

function cartSheet(S, V) {
  const sh = sheet({
    title: 'Чек',
    tall: true,
    head: () => h`<button class="hbtn danger-t" data-a="clear">${icon('trash')}</button>`,
    render: () => {
      if (!V.cart.length) return h`<div class="empty">${icon('cart')}<div>Чек пустой</div></div>`
      const sub = cartSub(S, V), total = cartTotal(S, V)
      const got = num(V.got)
      const pays = S.settings.pay || ['cash', 'card', 'transfer']
      return h`
        <div class="list">${V.cart.map((c, i) => {
          const p = S.store.get('products', c.p), z = sizeOf(p, c.k)
          if (!p || !z) return ''
          return h`<div class="row cart-row"><span class="main"><span class="t">${p.name}${z.l ? ' ' + z.l : ''}</span><span class="s">${c.sy ? syrShort(S, c.sy) + ' · ' : ''}${rub(z.price)}</span></span>
            <div class="stepper sm"><button data-a="m" data-i="${i}">${c.q > 1 ? icon('minus') : icon('x')}</button><b>${c.q}</b><button data-a="p" data-i="${i}">${icon('plus')}</button></div>
            <b class="end">${rub(z.price * c.q)}</b></div>`
        })}</div>
        ${S.mod('togo') ? h`<div class="seg"><button class="${!V.togo ? 'on' : ''}" data-a="togo" data-v="0">${icon('cup')} В зале</button><button class="${V.togo ? 'on' : ''}" data-a="togo" data-v="1">${icon('bag')} С собой</button></div>` : ''}
        ${canGuest(S) ? guestRow(S, V) : ''}
        ${S.mod('discount') && S.can('discount') && !V.gift ? h`<div class="disc-row">${V.disc ? h`<span>Скидка <b>−${rub(V.disc)}</b></span><button class="link" data-a="noDisc">убрать</button>` : h`<button class="link" data-a="disc">${icon('percent')} Скидка</button>`}</div>` : ''}
        <div class="seg pay">${pays.map((k) => h`<button class="${V.pay === k ? 'on' : ''}" data-a="pay" data-v="${k}">${icon(k === 'cash' ? 'cash' : k === 'card' ? 'card' : 'phone')} ${payTitle(k)}</button>`)}</div>
        ${V.pay === 'cash' && S.mod('change') ? h`<div class="change">
          <div class="field inline"><label>Получено</label><input name="got" inputmode="decimal" value="${V.got}" placeholder="${total}" data-i="gotIn"></div>
          <div class="chips wrap">${[total, roundUp(total, 100), roundUp(total, 500), 1000, 2000, 5000].filter((x, i, a) => x >= total && a.indexOf(x) === i).slice(0, 5).map((x) => h`<button class="chip" data-a="gotChip" data-v="${x}">${rub(x)}</button>`)}</div>
          <div class="change-out ${got && got < total ? 'bad' : ''}">${got ? (got >= total ? h`Сдача <b>${rub(got - total)}</b>` : h`Не хватает <b>${rub(total - got)}</b>`) : ''}</div>
        </div>` : ''}
        <div class="sum-line">${V.disc ? h`<span class="sub">${rub(sub)} − ${rub(V.disc)}</span>` : ''}<span>Итого</span><b>${rub(total)}</b></div>
        <div class="btns">
          ${S.mod('park') ? h`<button class="btn sec" data-a="park">${icon('pause')} Отложить</button>` : ''}
          <button class="btn big grow" data-a="go" data-once>Пробить ${rub(total)}</button>
        </div>`
    },
    actions: {
      m: (el, sh) => { const c = V.cart[+el.dataset.i]; c.q--; if (c.q <= 0) V.cart.splice(+el.dataset.i, 1); after(sh) },
      p: (el, sh) => { V.cart[+el.dataset.i].q++; after(sh) },
      clear: async (el, sh) => { if (await confirmDlg('Очистить чек?', '', 'Очистить', true)) { V.cart = []; V.disc = 0; V.got = ''; after(sh); sh.close() } },
      togo: (el, sh) => { V.togo = el.dataset.v === '1'; haptic(); after(sh) },
      pay: (el, sh) => { V.pay = el.dataset.v; haptic(); sh.update() },
      gotIn: (el, sh) => {
        V.got = el.value
        const t = cartTotal(S, V), g = num(V.got), out = sh.find('.change-out')
        out.className = 'change-out' + (g && g < t ? ' bad' : '')
        out.innerHTML = g ? (g >= t ? `Сдача <b>${rub(g - t)}</b>` : `Не хватает <b>${rub(t - g)}</b>`) : ''
      },
      gotChip: (el, sh) => { V.got = el.dataset.v; haptic(); sh.update() },
      disc: async (el, sh) => {
        const sub = cartSub(S, V)
        const { choiceDlg } = await import('../ui/ui.js')
        const v = await choiceDlg('Скидка', 'Сумма чека ' + rub(sub), [5, 10, 15, 20].map((p) => ({ label: p + '%', value: 'p' + p })).concat([{ label: 'Сумма в рублях…', value: 'rub' }]))
        if (!v) return
        if (v === 'rub') { const x = await promptDlg('Скидка, ₽', '', { type: 'text', mode: 'decimal' }); if (x === null) return; V.disc = Math.min(sub, r2(num(x))) }
        else V.disc = Math.round(sub * +v.slice(1) / 100)
        sh.update(); window.App.updateBars()
      },
      noDisc: (el, sh) => { V.disc = 0; after(sh) },
      guest: async (el, sh) => {
        const v = await promptDlg('Номер гостя', 'Гость видит его в своём профиле (страница заказа)', { type: 'text', mode: 'numeric', placeholder: 'Например, 104' }, 'Найти')
        if (!v) return
        const g = S.guestByNo(String(v).replace(/\D/g, ''))
        if (!g || g.deleted) { haptic('error'); return toast('Гость с номером ' + v + ' не найден', { kind: 'err' }) }
        V.guest = g.id; V.gift = 0; haptic('success'); sh.update()
      },
      noGuest: (el, sh) => { if (V.gift) V.disc = 0; V.guest = ''; V.gift = 0; after(sh) },
      gift: (el, sh) => {
        if (V.gift) { V.gift = 0; V.disc = 0 } else { V.gift = 1; V.disc = giftValue(S, V.cart.map((c) => { const z = sizeOf(S.store.get('products', c.p), c.k); return z ? z.price : 0 })) }
        haptic(); after(sh)
      },
      park: async (el, sh) => {
        const name = await promptDlg('Отложить заказ', 'Имя гостя или номер стола (можно оставить пустым)', { placeholder: 'Например, Марат' })
        if (name === null) return
        const list = loadPark(S)
        list.push({ id: uid(), name: name || 'Заказ ' + (list.length + 1), ts: Date.now(), cart: V.cart, togo: V.togo })
        savePark(S, list)
        V.cart = []; V.disc = 0; V.got = ''
        sh.close(); window.App.refresh(); toast('Заказ отложен')
      },
      go: async (el, sh) => {
        if (V.pay === 'cash' && S.mod('change') && V.got && num(V.got) < cartTotal(S, V)) { haptic('error'); return toast('Получено меньше суммы чека', { kind: 'err' }) }
        const total = cartTotal(S, V), got = num(V.got)
        const sale = await sell(S, V.cart, { pay: V.pay, togo: V.togo, disc: V.disc, cust: canGuest(S) ? V.guest : '', gift: V.gift })
        sh.close()
        V.cart = []; V.disc = 0; V.got = ''; V.togo = false; V.pay = S.prefs.pay || S.settings.pay[1] || 'card'; V.guest = ''; V.gift = 0
        haptic('success')
        flashDone(rub(total) + (got > total ? ' · сдача ' + rub(got - total) : ''))
        window.App.refresh()
        toast('Чек ' + rub(total) + ' · ' + payTitle(sale.pay), { action: { label: 'Отменить', fn: () => S.remove('sales', sale.id).then(() => toast('Чек отменён')) } })
      },
    },
  })
  function after(sh) {
    if (V.gift) V.disc = giftValue(S, V.cart.map((c) => { const z = sizeOf(S.store.get('products', c.p), c.k); return z ? z.price : 0 }))
    if (V.disc > cartSub(S, V)) V.disc = 0; sh.update(); window.App.updateBars(); window.App.render('kassa'); if (!V.cart.length) sh.close() }
  return sh
}
const roundUp = (x, step) => Math.ceil(x / step) * step

function guestRow(S, V) {
  const g = V.guest ? S.guest(V.guest) : null
  if (!g) return h`<div class="disc-row"><button class="link" data-a="guest">${icon('heart')} Гость (карта)</button></div>`
  return h`<div class="guest-row"><span class="ava sm">${(g.name || '?')[0].toUpperCase()}</span><span class="grow"><b>${g.name || 'Гость'}</b><span class="sub">${guestLine(S, g)}</span></span>
    ${g.free ? h`<button class="chip ${V.gift ? 'on' : 'accent'}" data-a="gift">${icon('gift')} ${V.gift ? 'Подарок −' + rub(V.disc) : 'Подарок'}</button>` : ''}
    <button class="hbtn" data-a="noGuest" aria-label="Убрать гостя">${icon('x')}</button></div>`
}

function parkedSheet(S, V) {
  sheet({
    title: 'Отложенные заказы',
    render: () => {
      const list = loadPark(S)
      if (!list.length) return h`<div class="empty">${icon('pause')}<div>Нет отложенных заказов</div></div>`
      return h`<div class="list">${list.map((x) => {
        let sum = 0
        const names = x.cart.map((c) => { const l = cartLine(S, c, x.togo); if (l) sum += l.item.pr * l.item.q; return l ? l.item.n + (c.q > 1 ? ' ×' + c.q : '') : '' }).filter(Boolean)
        return h`<div class="row"><span class="main"><span class="t">${x.name}</span><span class="s">${names.join(', ')}</span></span><b class="end">${rub(sum)}</b>
          <button class="btn sm" data-a="take" data-id="${x.id}">Открыть</button><button class="hbtn danger-t" data-a="del" data-id="${x.id}">${icon('trash')}</button></div>`
      })}</div>`
    },
    actions: {
      take: (el, sh) => {
        const list = loadPark(S), x = list.find((p) => p.id === el.dataset.id)
        if (!x) return
        if (V.cart.length) for (const c of x.cart) { const ex = V.cart.find((y) => y.key === c.key); if (ex) ex.q += c.q; else V.cart.push(c) }
        else { V.cart = x.cart; V.togo = x.togo }
        savePark(S, list.filter((p) => p.id !== x.id))
        sh.close(); window.App.refresh(); cartSheet(S, V)
      },
      del: async (el, sh) => {
        if (!(await confirmDlg('Удалить отложенный заказ?', '', 'Удалить', true))) return
        savePark(S, loadPark(S).filter((p) => p.id !== el.dataset.id)); sh.update(); window.App.refresh()
      },
    },
  })
}
