// Страница гостя: меню, корзина, время получения, статус заказа в реальном времени, история, карта гостя, уведомления.
// Гость пишет только имя (можно любое) — без телефона и почты. Профиль привязан к устройству ключом.
import PocketBase, { LocalAuthStore } from '../vendor/pocketbase.es.js'
import { h, raw, scope, installDelegation } from '../js/ui/dom.js'
import { icon } from '../js/ui/icons.js'
import { sheet, toast, haptic, confirmDlg, promptDlg, alertDlg, flashDone, topSheet } from '../js/ui/ui.js'
import { rub, plural, initials, colorFor, isIOS, isStandalone, num } from '../js/core/util.js'
import { pushStatus, currentSub, enablePush, disablePush, refreshPush, pushWhyText, setBadge } from '../js/core/push.js'
import { chime, unlockAudio } from '../js/core/sound.js'
import { loadQR, qrSvg } from '../js/ui/qr.js'

/* ======================= Адрес облака и хранилище ======================= */
const CFG = window.ASTORD_CONFIG || {}
const norm = (s) => { s = String(s || '').trim().replace(/\/+$/, ''); if (!s) return ''; if (!/^https?:\/\//i.test(s)) s = 'https://' + s; return s }
const hp = new URLSearchParams((location.hash || '').slice(1))
let SERVER = norm(hp.get('s')) || norm(CFG.server) || norm(safeGet('astord.guest.server')) || location.origin
safeSet('astord.guest.server', hp.get('s') ? SERVER : (safeGet('astord.guest.server') || ''))
const HOST = SERVER.replace(/^https?:\/\//, '')
const K = 'astord.guest.' + HOST
function safeGet(k) { try { return localStorage.getItem(k) } catch (_) { return null } }
function safeSet(k, v) { try { if (v === null || v === '') localStorage.removeItem(k); else localStorage.setItem(k, v) } catch (_) {} }
const jget = (k, d) => { try { const v = JSON.parse(safeGet(k)); return v == null ? d : v } catch (_) { return d } }

const pb = new PocketBase(SERVER, new LocalAuthStore(K + '.auth'))
pb.autoCancellation(false)

/* ======================= Состояние ======================= */
const G = {
  M: jget(K + '.menu', null), skew: 0, me: null, orders: jget(K + '.orders', []), cart: jget(K + '.cart', []),
  tab: 'menu', cat: '', pushOn: false, subs: false, loaded: false, offline: false,
}
const pad = (n) => (n < 10 ? '0' : '') + n
const nowS = () => Date.now() + G.skew
const tzo = () => (G.M ? num(G.M.tzo) : -new Date().getTimezoneOffset())
const loc = (ts) => new Date(ts + tzo() * 60000)
const tShop = (ts) => { const d = loc(ts); return pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()) }
const dayStartS = (ts) => { const d = loc(ts); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - tzo() * 60000 }
const hm = (s) => { const m = /^(\d{1,2}):(\d{2})$/.exec(s || ''); return m ? +m[1] * 60 + +m[2] : null }
const isToday = (ts) => dayStartS(ts) === dayStartS(nowS())
const whenTxt = (ts) => (isToday(ts) ? '' : 'завтра ') + 'к ' + tShop(ts)
const item = (id) => (G.M ? G.M.items.find((x) => x.id === id) : null)
const sizeOf = (it, k) => (it ? it.sizes.find((z) => z.k === k) : null)
const syrName = (id) => { const s = G.M && G.M.syrups.find((x) => x.id === id); return s ? s.short : '' }
const active = () => G.orders.filter((o) => o.status === 'new' || o.status === 'accepted' || o.status === 'ready')
const keyStr = () => safeGet(K + '.key') || ''
function errText(e) {
  if (!e) return 'Что-то пошло не так'
  if (!e.status) return 'Нет связи с кофейней. Проверьте интернет и попробуйте ещё раз.'
  const m = e.response && e.response.message
  if (m && /[а-яё]/i.test(m)) return m
  if (e.status === 429) return 'Слишком много попыток. Подождите минуту.'
  if (e.status === 401) return 'Нужно войти заново.'
  return 'Ошибка (' + e.status + '). Попробуйте ещё раз.'
}

// Можно ли заказать «как можно скорее» прямо сейчас
function openNow() {
  const M = G.M
  if (!M || !M.on || M.pause) return false
  const f = hm(M.hours.from), t = hm(M.hours.to)
  if (f === null || t === null) return false
  const st = dayStartS(nowS())
  return nowS() >= st + f * 60000 && nowS() <= st + t * 60000 - 5 * 60000
}
// Время получения: слоты на сегодня или завтра
function slots(day) {
  const M = G.M
  if (!M) return []
  const f = hm(M.hours.from), t = hm(M.hours.to), step = (num(M.slot) || 5) * 60000
  if (f === null || t === null) return []
  const st = dayStartS(nowS()) + day * 86400000
  const from = Math.max(st + f * 60000, nowS() + (num(M.prep) + 2) * 60000)
  const to = st + t * 60000
  const out = []
  let x = Math.ceil((from + tzo() * 60000) / step) * step - tzo() * 60000
  for (; x <= to && out.length < 96; x += step) out.push(x)
  return out
}

/* ======================= Отрисовка ======================= */
const $ = (s) => document.querySelector(s)
function render() {
  const M = G.M
  document.title = M ? M.name + ' — заказ' : 'Заказ онлайн'
  $('#hdr').innerHTML = String(h`<div class="hdr-in"><div class="hdr-title">${G.tab === 'menu' ? (M ? M.name : 'Меню') : G.tab === 'orders' ? 'Мои заказы' : 'Профиль'}</div>
    <div class="hdr-right">${G.offline ? h`<span class="sync off">${icon('cloudoff')}</span>` : ''}</div></div>`)
  const view = $('#views')
  const top = view.firstElementChild ? view.firstElementChild.scrollTop : 0
  view.innerHTML = String(h`<section class="view on" data-scope="g">${G.tab === 'menu' ? menuView() : G.tab === 'orders' ? ordersView() : profileView()}</section>`)
  if (G.keepScroll) view.firstElementChild.scrollTop = top
  G.keepScroll = false
  const n = active().length
  $('#tabbar').innerHTML = String(h`<div class="tabbar-in" data-scope="g">
    <button class="tb ${G.tab === 'menu' ? 'on' : ''}" data-a="tab" data-v="menu">${icon('cup')}<span>Меню</span></button>
    <button class="tb ${G.tab === 'orders' ? 'on' : ''}" data-a="tab" data-v="orders">${icon('bag')}<span>Заказы</span>${n ? h`<i class="tb-badge">${n}</i>` : ''}</button>
    <button class="tb ${G.tab === 'profile' ? 'on' : ''}" data-a="tab" data-v="profile">${icon('person')}<span>Профиль</span></button></div>`)
  bar()
  setBadge(active().filter((o) => o.status === 'ready').length)
}
function bar() {
  const b = $('#cartbar')
  const cnt = G.cart.reduce((s, c) => s + c.q, 0)
  if (!cnt || G.tab !== 'menu') { b.classList.remove('on'); b.innerHTML = ''; return }
  b.dataset.scope = 'g'
  b.innerHTML = String(h`<button class="cartbar-btn" data-a="cart"><span class="cb-n">${cnt}</span><span class="cb-t">Корзина</span><b>${rub(cartSum())}</b>${icon('right')}</button>`)
  b.classList.add('on')
}
const cartSum = () => G.cart.reduce((s, c) => { const z = sizeOf(item(c.p), c.k); return s + (z ? z.price * c.q : 0) }, 0)
const saveCart = () => safeSet(K + '.cart', JSON.stringify(G.cart))

function statusLine() {
  const M = G.M
  if (!M.on) return h`<div class="g-status closed"><span class="dot"></span>Онлайн-заказ сейчас недоступен — ждём вас в кофейне</div>`
  if (M.pause) return h`<div class="g-status closed"><span class="dot"></span>Небольшая пауза — скоро снова принимаем заказы</div>`
  if (openNow()) return h`<div class="g-status"><span class="dot live"></span>Принимаем заказы до ${M.hours.to} · готовим ~${M.prep} мин</div>`
  return h`<div class="g-status closed"><span class="dot"></span>Сейчас закрыто · приём с ${M.hours.from} до ${M.hours.to}${M.ahead ? ' — можно заказать заранее' : ''}</div>`
}

function menuView() {
  const M = G.M
  if (!M) return h`<div class="empty big">${G.offline ? icon('cloudoff') : h`<span class="spin"></span>`}<div>${G.offline ? 'Нет связи с кофейней. Проверьте интернет.' : 'Загружаем меню…'}</div>${G.offline ? h`<button class="btn sec" data-a="retry">Повторить</button>` : ''}</div>`
  const cats = M.cats.filter((c) => M.items.some((i) => i.cat === c))
  const qty = (id) => G.cart.reduce((s, c) => s + (c.p === id ? c.q : 0), 0)
  const list = G.cat ? M.items.filter((i) => i.cat === G.cat) : M.items
  const groups = G.cat ? [G.cat] : cats
  const stale = G.me && M.consent.on && G.me.consent && G.me.cver !== M.consent.ver
  return h`<div class="pad">
    <div class="g-hero">${statusLine()}</div>
    ${M.msg ? h`<div class="banner g-msg">${icon('info')}<span>${M.msg}</span></div>` : ''}
    ${stale ? h`<button class="banner warn tap" data-a="reconsent">${icon('shield')}<span><b>Обновились условия обработки данных</b><small>Прочитайте и подтвердите, чтобы заказывать дальше</small></span>${icon('right', 'chev')}</button>` : ''}
    ${active().length ? h`<button class="banner tap" data-a="tab" data-v="orders">${icon('bag')}<span><b>${activeTitle(active()[0])}</b><small>Заказ № ${active()[0].num} · нажмите, чтобы открыть</small></span>${icon('right', 'chev')}</button>` : ''}
    <div class="chips sticky"><button class="chip ${!G.cat ? 'on' : ''}" data-a="cat" data-v="">Всё</button>${cats.map((c) => h`<button class="chip ${G.cat === c ? 'on' : ''}" data-a="cat" data-v="${c}">${c}</button>`)}</div>
    ${groups.map((c) => { const its = list.filter((i) => i.cat === c); return its.length ? h`<div class="g-cat">${c}</div><div class="g-items">${its.map((i) => {
      const lo = Math.min(...i.sizes.map((z) => z.price)), hi = Math.max(...i.sizes.map((z) => z.price))
      const q = qty(i.id)
      return h`<button class="g-item ${i.stop ? 'stop' : ''}" data-a="item" data-id="${i.id}"><span class="main"><span class="t">${i.name}</span>
        <span class="s">${i.stop ? 'Сейчас нет в наличии' : i.desc || i.sizes.map((z) => z.l).filter(Boolean).join(' / ')}</span></span>
        ${q ? h`<span class="q">${q}</span>` : ''}<span class="pr">${lo === hi ? rub(lo) : 'от ' + rub(lo)}${i.sizes.length > 1 ? h`<small>${i.sizes.map((z) => z.l).filter(Boolean).join(' / ')}</small>` : ''}</span></button>`
    })}</div>` : '' })}
    <div class="bar-space"></div>
  </div>`
}
function activeTitle(o) {
  return o.status === 'new' ? 'Заказ отправлен — ждём подтверждения' : o.status === 'accepted' ? 'Готовим · будет готов ' + whenTxt(o.eta || o.at) : 'Ваш заказ готов — заберите!'
}

function stepsHtml(o) {
  const lv = o.status === 'new' ? 0 : o.status === 'accepted' ? 1 : 2
  return h`<div class="g-steps">${[0, 1, 2].map((i) => h`<i class="${i <= lv ? 'on' : ''} ${i === lv && lv < 2 ? 'cur' : ''}"></i>`)}</div>
    <div class="g-steplbl"><span class="on">Отправлен</span><span class="${lv >= 1 ? 'on' : ''}">Готовим</span><span class="${lv >= 2 ? 'on' : ''}">Готов</span></div>`
}
function linesHtml(o) {
  return h`<div class="g-lines">${(o.items || []).map((i) => h`<div><span>${i.q > 1 ? i.q + ' × ' : ''}${i.n}${i.syn ? ' + ' + i.syn : ''}</span><span>${rub(i.q * i.pr)}</span></div>`)}
    ${o.gift ? h`<div><span>Подарок по карте</span><span class="good-t">−${rub(o.disc)}</span></div>` : ''}
    <div class="tot"><span>${o.togo ? 'С собой' : 'В зале'}</span><span>${rub(o.sum)}</span></div>
    ${o.note ? h`<div class="sub">Комментарий: ${o.note}</div>` : ''}</div>`
}
function orderCard(o) {
  const big = o.status === 'new' ? 'Заказ отправлен' : o.status === 'accepted' ? 'Готовим' : o.status === 'ready' ? 'Готов! Заберите на стойке' : o.status === 'done' ? 'Выдан' : 'Отменён'
  const sub = o.status === 'new' ? 'Кофейня скоро подтвердит заказ' + (o.asap ? '' : ' · получение ' + whenTxt(o.at))
    : o.status === 'accepted' ? 'Будет готов ' + whenTxt(o.eta || o.at)
      : o.status === 'ready' ? 'Назовите номер ' + o.num + ' или имя «' + (o.name || '') + '»'
        : o.status === 'cancelled' ? (o.why || '') : ''
  return h`<div class="g-order ${o.status}" id="o-${o.id}">
    <div class="g-num"><b>№ ${o.num}</b><span>${tShop(o.ts)}${isToday(o.ts) ? '' : ' · ' + new Date(o.ts).toLocaleDateString('ru-RU')}</span></div>
    <div class="g-big">${big}</div><div class="sub">${sub}</div>
    ${o.status === 'new' || o.status === 'accepted' || o.status === 'ready' ? stepsHtml(o) : ''}
    ${linesHtml(o)}
    ${o.status === 'new' ? h`<button class="btn ghost full danger-t" data-a="cancel" data-id="${o.id}">Отменить заказ</button>` : ''}
  </div>`
}
function pushPrompt() {
  if (G.pushOn) return ''
  const ps = pushStatus()
  if (!ps.ok && ps.why === 'install') return h`<div class="g-prompt">${icon('bell')}<div class="grow"><b>Узнать о готовности, даже если закроете страницу</b>
    <span class="sub">На iPhone для этого добавьте страницу на экран «Домой» — это 10 секунд.</span><br><button class="btn sm" data-a="install">Как это сделать</button></div></div>`
  if (!ps.ok) return ''
  return h`<div class="g-prompt">${icon('bell')}<div class="grow"><b>Сообщить, когда заказ будет готов?</b><span class="sub">Пришлём уведомление — можно не держать страницу открытой.</span><br><button class="btn sm" data-a="pushOn" data-once>Включить уведомления</button></div></div>`
}
function ordersView() {
  if (!G.me) return h`<div class="pad"><div class="empty big">${icon('bag')}<div><b>Здесь появятся ваши заказы</b></div><div class="sub">Выберите напитки в меню — мы приготовим к вашему приходу.</div><button class="btn" data-a="tab" data-v="menu">Открыть меню</button>
    <button class="btn ghost" data-a="keyLogin">Уже заказывали на другом устройстве?</button></div></div>`
  const act = active().sort((a, b) => a.ts - b.ts)
  const hist = G.orders.filter((o) => !act.includes(o)).sort((a, b) => b.ts - a.ts)
  return h`<div class="pad">
    ${act.length ? h`${pushPrompt()}${act.map(orderCard)}` : h`<div class="empty">${icon('bag')}<div>Активных заказов нет</div><button class="btn" data-a="tab" data-v="menu">Заказать ещё</button></div>`}
    ${hist.length ? h`<div class="list-title">История · ${G.me.n || 0} ${plural(G.me.n || 0, 'покупка', 'покупки', 'покупок')}</div>
      <div class="list">${hist.slice(0, 30).map((o) => h`<div class="row"><span class="main"><span class="t">№ ${o.num} · ${rub(o.sum)}</span>
        <span class="s">${new Date(o.ts).toLocaleDateString('ru-RU')} · ${(o.items || []).map((i) => i.n + (i.q > 1 ? ' ×' + i.q : '')).join(', ')}</span>
        ${o.status === 'cancelled' ? h`<span class="s">${o.why || 'Отменён'}</span>` : ''}</span>
        <button class="btn sm sec" data-a="repeat" data-id="${o.id}">Повторить</button></div>`)}</div>` : ''}
  </div>`
}
function stampsHtml() {
  const M = G.M, me = G.me
  if (!M || !M.loyalty || !M.loyalty.on || !me) return ''
  const every = M.loyalty.every
  const st = Math.min(every, num(me.st))
  return h`<div class="card"><div class="row-flex"><b>Карта гостя</b><span class="sub">${me.free ? h`<b class="good-t">Подарок ждёт вас: ${me.free}</b>` : 'ещё ' + (every - st) + ' до подарка'}</span></div>
    <div class="stamps big" style="${every <= 8 ? 'grid-template-columns:repeat(' + every + ',1fr)' : ''}">${Array.from({ length: every }, (_, i) => h`<i class="${i < st ? 'on' : ''} ${i === every - 1 ? 'gift' : ''}">${i === every - 1 ? icon('gift') : icon('cup')}</i>`)}</div>
    <p class="hint">Каждый ${every}-й напиток — в подарок${M.loyalty.max ? ' (до ' + rub(M.loyalty.max) + ')' : ''}. Штампы ставятся за онлайн-заказы и за покупки на кассе — просто назовите свой номер.</p></div>`
}
function profileView() {
  const me = G.me
  if (!me) return h`<div class="pad"><div class="empty big">${icon('person')}<div><b>Профиль появится после первого заказа</b></div>
    <div class="sub">Нужно только имя — без телефона и почты.</div>
    <button class="btn sec" data-a="keyLogin">Войти по ключу с другого устройства</button></div>${aboutBlock()}</div>`
  return h`<div class="pad">
    <button class="me-card tap" data-a="rename"><div class="ava lg" style="background:${colorFor(me.name || me.id)}">${initials(me.name || '?')}</div>
      <div class="grow"><div class="me-name">${me.name || 'Гость'}</div><div class="sub">${me.n ? 'Вы заказывали ' + me.n + ' ' + plural(me.n, 'раз', 'раза', 'раз') : 'Нажмите, чтобы изменить имя'}</div></div>${icon('edit', 'chev')}</button>
    <div class="card g-card-no"><span class="sub">Ваш номер гостя</span><b>${me.no}</b><span class="sub">Назовите его на кассе${G.M && G.M.loyalty && G.M.loyalty.on ? ' — покупка добавится в вашу карту' : ''}</span></div>
    ${stampsHtml()}
    <div class="list">
      <button class="row nav" data-a="notify"><span class="row-ic">${icon(G.pushOn ? 'bell' : 'belloff')}</span><span class="main"><span class="t">Уведомления о заказе</span><span class="s">${G.pushOn ? 'Включены на этом устройстве' : 'Выключены'}</span></span>${icon('right', 'chev')}</button>
      <button class="row nav" data-a="transfer"><span class="row-ic">${icon('qr')}</span><span class="main"><span class="t">Открыть профиль на другом устройстве</span><span class="s">Ссылка или QR-код с вашим ключом</span></span>${icon('right', 'chev')}</button>
      ${isIOS() && !isStandalone() ? h`<button class="row nav" data-a="install"><span class="row-ic">${icon('download')}</span><span class="main"><span class="t">Добавить на экран «Домой»</span><span class="s">Открывается как приложение, приходят уведомления</span></span>${icon('right', 'chev')}</button>` : ''}
    </div>
    ${aboutBlock()}
    <div class="list">
      <button class="row nav" data-a="docs"><span class="row-ic">${icon('shield')}</span><span class="main"><span class="t">Мои данные и согласие</span><span class="s">Что хранится и зачем</span></span>${icon('right', 'chev')}</button>
      <button class="row danger" data-a="delete"><span class="row-ic">${icon('trash')}</span><span class="main"><span class="t">Удалить мои данные</span></span></button>
    </div>
    <p class="hint center">ASTORD · ${window.ASTORD_VERSION || ''}</p>
  </div>`
}
function aboutBlock() {
  const M = G.M
  if (!M) return ''
  return h`<div class="list-title">О кофейне</div><div class="list">
    <div class="row"><span class="main"><span class="t">${M.name}</span><span class="s">Онлайн-заказы: ${M.hours.from}–${M.hours.to}${M.ahead ? ', можно заранее на завтра' : ''}</span></span></div>
    ${M.msg ? h`<div class="row"><span class="main"><span class="s">${M.msg}</span></span></div>` : ''}</div>`
}

/* ======================= Шторки ======================= */
function itemSheet(id) {
  const it = item(id)
  if (!it) return
  if (it.stop) { haptic('error'); return toast('«' + it.name + '» сейчас нет в наличии') }
  const st = { k: it.sizes[it.sizes.length > 1 ? 1 : 0].k, sy: it.syrReq && G.M.syrups[0] ? G.M.syrups[0].id : '', q: 1 }
  if (it.sizes.length > 1 && !sizeOf(it, st.k)) st.k = it.sizes[0].k
  const sh = sheet({
    title: it.name,
    render: () => {
      const z = sizeOf(it, st.k)
      return h`${it.desc ? h`<p class="hint" style="margin-top:0">${it.desc}</p>` : ''}
        ${it.sizes.length > 1 ? h`<div class="list-title">Размер</div><div class="sizes">${it.sizes.map((x) => h`<button class="size ${st.k === x.k ? 'on' : ''}" data-a="k" data-v="${x.k}"><b>${x.l || 'Стандарт'}</b><span>${rub(x.price)}</span></button>`)}</div>` : ''}
        ${it.syr && G.M.syrups.length ? h`<div class="list-title">Сироп${it.syrReq ? '' : ' — по желанию, без доплаты'}</div><div class="chips wrap">
          ${!it.syrReq ? h`<button class="chip ${!st.sy ? 'on' : ''}" data-a="sy" data-v="">Без сиропа</button>` : ''}
          ${G.M.syrups.map((s) => h`<button class="chip ${st.sy === s.id ? 'on' : ''}" data-a="sy" data-v="${s.id}">${s.short}</button>`)}</div>` : ''}
        <div class="pick-row"><span class="sub">Количество</span><div class="stepper"><button data-a="qm">${icon('minus')}</button><b>${st.q}</b><button data-a="qp">${icon('plus')}</button></div></div>
        <button class="btn big full" data-a="add">Добавить · ${rub(z.price * st.q)}</button>`
    },
    actions: {
      k: (el, sh) => { st.k = el.dataset.v; haptic(); sh.update() },
      sy: (el, sh) => { st.sy = el.dataset.v; haptic(); sh.update() },
      qm: (el, sh) => { st.q = Math.max(1, st.q - 1); sh.update() },
      qp: (el, sh) => { st.q = Math.min(10, st.q + 1); haptic(); sh.update() },
      add: (el, sh) => {
        const ex = G.cart.find((c) => c.p === it.id && c.k === st.k && (c.sy || '') === st.sy)
        if (ex) ex.q = Math.min(10, ex.q + st.q); else G.cart.push({ p: it.id, k: st.k, sy: st.sy, q: st.q })
        saveCart(); haptic('success'); sh.close(); G.keepScroll = true; render()
        const b = document.querySelector('#cartbar .cartbar-btn'); if (b) { b.classList.remove('bump'); void b.offsetWidth; b.classList.add('bump') }
      },
    },
  })
}

function cartSheet() {
  const M = G.M
  const st = { togo: M.here === false ? true : M.togo === false ? false : true, asap: openNow(), day: openNow() || slots(0).length ? 0 : 1, at: 0, note: '', gift: false, name: '', consent: false }
  if (!st.asap) { const l = slots(st.day); st.at = l[0] || 0 }
  const sh = sheet({
    title: 'Ваш заказ',
    tall: true,
    head: () => h`<button class="hbtn danger-t" data-a="clear" aria-label="Очистить">${icon('trash')}</button>`,
    render: () => {
      G.cart = G.cart.filter((c) => sizeOf(item(c.p), c.k))
      if (!G.cart.length) return h`<div class="empty">${icon('cart')}<div>Корзина пуста</div></div>`
      const sum = cartSum()
      const today = slots(0), tom = M.ahead ? slots(1) : []
      const dayList = st.day ? tom : today
      const gift = M.loyalty && M.loyalty.on && G.me && G.me.free > 0
      const giftVal = gift ? Math.min(Math.max(...G.cart.map((c) => sizeOf(item(c.p), c.k).price)), M.loyalty.max || Infinity) : 0
      const total = Math.max(0, sum - (st.gift ? giftVal : 0))
      const stop = G.cart.filter((c) => item(c.p).stop)
      return h`
        <div class="list">${G.cart.map((c, i) => { const it = item(c.p), z = sizeOf(it, c.k); return h`<div class="row cart-row"><span class="main"><span class="t">${it.name}${z.l ? ' ' + z.l : ''}</span>
          <span class="s">${c.sy ? syrName(c.sy) + ' · ' : ''}${it.stop ? h`<span class="danger-t">нет в наличии</span>` : rub(z.price)}</span></span>
          <div class="stepper sm"><button data-a="m" data-i="${i}">${c.q > 1 ? icon('minus') : icon('x')}</button><b>${c.q}</b><button data-a="p" data-i="${i}">${icon('plus')}</button></div></div>` })}</div>
        ${M.togo !== false && M.here !== false ? h`<div class="seg"><button class="${st.togo ? 'on' : ''}" data-a="togo" data-v="1">${icon('bag')} С собой</button><button class="${!st.togo ? 'on' : ''}" data-a="togo" data-v="0">${icon('cup')} В зале</button></div>` : ''}
        <div class="list-title">Когда заберёте</div>
        ${openNow() ? h`<div class="chips wrap"><button class="chip ${st.asap ? 'on' : ''}" data-a="asap">Как можно скорее · ~${M.prep} мин</button></div>` : ''}
        ${today.length || tom.length ? h`${tom.length && today.length ? h`<div class="seg mini" style="margin-bottom:8px"><button class="${!st.day ? 'on' : ''}" data-a="day" data-v="0">Сегодня</button><button class="${st.day ? 'on' : ''}" data-a="day" data-v="1">Завтра</button></div>` : !today.length ? h`<p class="hint">Сегодня уже не успеем — выберите время на завтра.</p>` : ''}
          <div class="slots">${dayList.map((t) => h`<button class="chip ${!st.asap && st.at === t ? 'on' : ''}" data-a="slot" data-v="${t}">${tShop(t)}</button>`)}</div>` : !openNow() ? h`<p class="hint warn-t">Сейчас заказать нельзя — приём заказов ${M.hours.from}–${M.hours.to}.</p>` : ''}
        <div class="field"><label>Комментарий</label><input data-i="note" value="${st.note}" maxlength="200" placeholder="Например: без сахара, погорячее"></div>
        ${gift ? h`<label class="check-row"><input type="checkbox" data-i="gift" ${st.gift ? 'checked' : ''}><span><b>Использовать подарок</b><small>Самый дорогой напиток бесплатно: −${rub(giftVal)}</small></span></label>` : ''}
        ${!G.me ? h`<div class="list-title">Как к вам обращаться</div>
          <div class="field"><input name="gname" data-i="gname" value="${st.name}" maxlength="40" placeholder="Имя — так мы позовём вас за заказом" autocomplete="given-name"><small>Можно любое — телефон и почта не нужны</small></div>
          ${M.consent.on ? h`<label class="check-row"><input type="checkbox" data-i="consent" ${st.consent ? 'checked' : ''}><span><b>Согласен(на) на обработку персональных данных</b><small>Имя и история заказов — чтобы выполнить заказ. <button class="link" data-a="readConsent">Прочитать согласие</button></small></span></label>` : ''}` : ''}
        ${M.msg ? h`<p class="hint">${M.msg}</p>` : ''}
        ${stop.length ? h`<p class="hint danger-t">Уберите позиции, которых нет в наличии.</p>` : ''}
        <div class="sum-line">${st.gift ? h`<span class="sub">${rub(sum)} − ${rub(giftVal)}</span>` : ''}<span>Итого</span><b>${rub(total)}</b></div>
        <button class="btn big full" data-a="go" data-once ${stop.length || (!st.asap && !st.at) || !M.on || M.pause ? 'disabled' : ''}>Заказать${st.asap ? '' : st.at ? ' ' + whenTxt(st.at) : ''} · ${rub(total)}</button>
        ${M.msg ? '' : h`<p class="hint center">Оплата при получении</p>`}`
    },
    actions: {
      m: (el, sh) => { const c = G.cart[+el.dataset.i]; c.q--; if (c.q <= 0) G.cart.splice(+el.dataset.i, 1); saveCart(); haptic(); sh.update(); render(); if (!G.cart.length) sh.close() },
      p: (el, sh) => { const c = G.cart[+el.dataset.i]; c.q = Math.min(10, c.q + 1); saveCart(); haptic(); sh.update(); render() },
      clear: async (el, sh) => { if (await confirmDlg('Очистить корзину?', '', 'Очистить', true)) { G.cart = []; saveCart(); sh.close(); render() } },
      togo: (el, sh) => { st.togo = el.dataset.v === '1'; haptic(); sh.update() },
      asap: (el, sh) => { st.asap = true; st.at = 0; haptic(); sh.update() },
      day: (el, sh) => { st.day = +el.dataset.v; st.asap = false; st.at = slots(st.day)[0] || 0; haptic(); sh.update() },
      slot: (el, sh) => { st.asap = false; st.at = +el.dataset.v; haptic(); sh.update() },
      note: (el) => { st.note = el.value },
      gift: (el, sh) => { st.gift = el.checked; sh.update() },
      gname: (el) => { st.name = el.value },
      consent: (el) => { st.consent = el.checked },
      readConsent: () => consentSheet(),
      go: async (el, sh) => {
        try {
          if (!G.me) {
            const name = (st.name || '').trim()
            if (!name) { haptic('error'); const f = sh.find('[name=gname]'); if (f) f.focus(); return toast('Как к вам обращаться?', { kind: 'err' }) }
            if (M.consent.on && !st.consent) { haptic('error'); return toast('Отметьте согласие на обработку данных', { kind: 'err' }) }
            await join(name, st.consent)
          }
          const body = { items: G.cart.map((c) => ({ p: c.p, k: c.k, sy: c.sy || '', q: c.q })), asap: st.asap, at: st.asap ? 0 : st.at, togo: st.togo, note: st.note, gift: st.gift }
          const o = await pb.send('/api/astord/c/order', { method: 'POST', body })
          upsertOrder(o)
          G.cart = []; saveCart()
          sh.close(); haptic('success'); flashDone('Заказ № ' + o.num + ' отправлен')
          G.tab = 'orders'; render()
          subscribe()
          refreshMe()
        } catch (e) { haptic('error'); toast(errText(e), { kind: 'err', ms: 5000 }); if (e && e.status === 400) loadMenu().then(() => sh.update()) }
      },
    },
  })
}

function consentSheet(accept) {
  const M = G.M
  sheet({
    title: 'Согласие на обработку данных',
    tall: true,
    render: () => h`<div class="consent-text" style="max-height:none">${M.consent.text}</div>
      <p class="hint">Что хранится: имя, которое вы указали, ваш номер гостя, история заказов и покупок, адрес для уведомлений этого устройства. Телефон и почта не собираются. Данные не передаются третьим лицам.</p>
      ${accept ? h`<button class="btn big full" data-a="ok" data-once>Принимаю</button>` : ''}`,
    actions: {
      ok: async (el, sh) => {
        try { G.me = await pb.send('/api/astord/c/consent', { method: 'POST', body: {} }); sh.close(); toast('Спасибо!'); render() } catch (e) { toast(errText(e), { kind: 'err' }) }
      },
    },
  })
}

function installSheet() {
  // ссылка с ключом — чтобы приложение на экране «Домой» открылось с вашим профилем (у него своё хранилище)
  const k = keyStr()
  const restore = location.href
  if (k) history.replaceState(null, '', location.pathname + location.search + '#' + linkHash(k))
  sheet({
    title: 'На экран «Домой»',
    onClose: () => history.replaceState(null, '', restore.split('#')[0]),
    render: () => h`<ol class="g-steps-ios">
        <li>Нажмите ${icon('share')} «Поделиться» внизу Safari.</li>
        <li>Выберите «На экран „Домой“» и нажмите «Добавить».</li>
        <li>Откройте «Заказ» с экрана «Домой» — профиль и заказы будут там.</li>
        <li>Включите уведомления — придут, когда заказ будет готов.</li></ol>
      ${k ? h`<p class="hint">Если в приложении профиль не открылся — нажмите там «Уже заказывали на другом устройстве?» и вставьте ключ:</p>
        <button class="btn sec full" data-a="copyKey">${icon('copy')} Скопировать ключ</button>
        <p class="hint">Пока это окно открыто, ссылка содержит ваш ключ — не отправляйте её другим.</p>` : ''}`,
    actions: { copyKey: async () => { try { await navigator.clipboard.writeText(k); toast('Ключ скопирован') } catch (_) { toast(k, { ms: 8000 }) } } },
  })
}
const linkHash = (k) => { const p = new URLSearchParams(); if (SERVER !== (norm(CFG.server) || location.origin)) p.set('s', SERVER); p.set('k', k); return p.toString() }

async function notifySheet() {
  const sh = sheet({
    title: 'Уведомления',
    render: () => {
      const ps = pushStatus()
      return h`<div class="card notify-card ${G.pushOn ? 'on' : ''}">${icon(G.pushOn ? 'bell' : 'belloff')}<div class="grow"><b>${G.pushOn ? 'Включены' : 'Выключены'}</b>
        <div class="sub">Сообщим, когда кофейня примет заказ и когда он будет готов. Ничего лишнего и никакой рекламы.</div></div></div>
        ${!ps.ok ? h`<div class="banner warn">${icon('info')}<span>${pushWhyText(ps.why)}</span></div>${ps.why === 'install' ? h`<button class="btn full" data-a="inst">Как добавить на экран «Домой»</button>` : ''}`
          : G.pushOn ? h`<div class="btns"><button class="btn sec" data-a="test" data-once>Проверить</button><button class="btn sec danger-t" data-a="off" data-once>Выключить</button></div>`
            : h`<button class="btn big full" data-a="on" data-once>${icon('bell')} Включить</button>`}`
    },
    actions: {
      inst: (el, sh) => { sh.close(); installSheet() },
      on: async (el, sh) => { await turnOnPush(); sh.update() },
      off: async (el, sh) => { await disablePush(pushApi()); G.pushOn = false; sh.update(); render() },
      test: async () => { try { const r = await pb.send('/api/astord/push/test', { method: 'POST', body: {} }); toast(r.sent ? 'Отправлено — уведомление придёт через пару секунд' : 'Не удалось доставить — выключите и включите снова', { ms: 4000 }) } catch (e) { toast(errText(e), { kind: 'err' }) } },
    },
  })
  return sh
}
const pushApi = () => ({
  key: async () => (await pb.send('/api/astord/push/key', { method: 'GET' })).key,
  save: (sub) => pb.send('/api/astord/push/sub', { method: 'POST', body: sub }),
  drop: (ep) => pb.send('/api/astord/push/unsub', { method: 'POST', body: { endpoint: ep } }),
})
async function turnOnPush() {
  try { await enablePush(pushApi()); G.pushOn = true; haptic('success'); toast('Готово! Сообщим, когда заказ будет готов'); render() } catch (e) {
    if (e && e.why === 'install') return installSheet()
    toast(e && e.why ? pushWhyText(e.why) : errText(e), { kind: 'err', ms: 6000 })
  }
}

async function transferSheet() {
  const k = keyStr()
  if (!k) return alertDlg('Ключ не найден', 'Этот профиль открыт без ключа. Откройте его на устройстве, где вы оформляли первый заказ.')
  const url = location.origin + location.pathname + '#' + linkHash(k)
  let svg = ''
  try { await loadQR('../'); svg = qrSvg(url) } catch (_) {}
  sheet({
    title: 'Профиль на другом устройстве',
    render: () => h`<div class="invite-card">${svg ? h`<div class="qr">${raw(svg)}</div>` : ''}
        <div class="sub">Наведите камеру другого телефона на код или откройте ссылку — там будут ваши заказы и карта гостя.</div></div>
      <div class="btns"><button class="btn sec" data-a="copy">${icon('copy')} Ссылка</button><button class="btn sec" data-a="key">${icon('key')} Ключ</button></div>
      <p class="hint warn-t">Не отправляйте ссылку и ключ другим людям — с ними можно заказывать от вашего имени.</p>`,
    actions: {
      copy: async () => { try { await navigator.clipboard.writeText(url); toast('Ссылка скопирована') } catch (_) { toast(url, { ms: 8000 }) } },
      key: async () => { try { await navigator.clipboard.writeText(k); toast('Ключ скопирован') } catch (_) { toast(k, { ms: 8000 }) } },
    },
  })
}

/* ======================= Данные ======================= */
async function loadMenu() {
  try {
    const t0 = Date.now()
    const M = await pb.send('/api/astord/c/menu', { method: 'GET' })
    G.skew = M.now ? M.now - Math.round((t0 + Date.now()) / 2) : 0
    G.M = M; G.offline = false
    safeSet(K + '.menu', JSON.stringify(M))
  } catch (e) { G.offline = !e.status }
}
async function join(name, consent) {
  const res = await pb.send('/api/astord/c/join', { method: 'POST', body: { name, consent: !!consent } })
  pb.authStore.save(res.token, res.record)
  safeSet(K + '.key', res.meta && res.meta.key)
  G.me = res.record
}
async function loginKey(k) {
  const [id, secret] = String(k || '').trim().split('.')
  if (!id || !secret) throw new Error('Неверный ключ')
  const res = await pb.collection('customers').authWithPassword(id, secret)
  safeSet(K + '.key', id + '.' + secret)
  G.me = res.record
  await loadOrders()
  subscribe()
}
async function refreshMe() {
  if (!pb.authStore.isValid && !keyStr()) return
  try {
    if (pb.authStore.isValid) { const r = await pb.collection('customers').authRefresh(); G.me = r.record }
    else await loginKey(keyStr())
  } catch (e) {
    if (e.status === 401 && keyStr()) { try { await loginKey(keyStr()); return } catch (_) {} }
    if (e.status === 401 || e.status === 403 || e.status === 404) { pb.authStore.clear(); G.me = null; if (e.status !== 401) safeSet(K + '.key', '') }
  }
}
async function loadOrders() {
  if (!G.me) return
  try {
    const res = await pb.collection('orders').getList(1, 60, { sort: '-ts' })
    G.orders = res.items.map(clean)
    safeSet(K + '.orders', JSON.stringify(G.orders.slice(0, 30)))
  } catch (_) {}
}
const clean = (r) => { const o = Object.assign({}, r); delete o.collectionId; delete o.collectionName; delete o.expand; return o }
function upsertOrder(o) {
  o = clean(o)
  const i = G.orders.findIndex((x) => x.id === o.id)
  const prev = i >= 0 ? G.orders[i] : null
  if (i >= 0) G.orders[i] = o; else G.orders.unshift(o)
  safeSet(K + '.orders', JSON.stringify(G.orders.slice(0, 30)))
  return prev
}
// Изменения статуса — сразу на экране, со звуком
function onOrderEvent(e) {
  if (e.action === 'delete') { G.orders = G.orders.filter((x) => x.id !== e.record.id); render(); return }
  const prev = upsertOrder(e.record)
  const o = e.record
  if (prev && prev.status !== o.status) {
    if (o.status === 'accepted') { chime('soft'); toast('Заказ № ' + o.num + ' принят — будет готов ' + whenTxt(o.eta || o.at)) }
    if (o.status === 'ready') { chime('ready', 0.6); try { navigator.vibrate && navigator.vibrate([200, 100, 200, 100, 300]) } catch (_) {} flashDone('Заказ готов!'); toast('Заказ № ' + o.num + ' готов — заберите на стойке', { ms: 6000 }) }
    if (o.status === 'cancelled' && o.cby !== 'cust') { haptic('error'); toast('Заказ № ' + o.num + ' отменён: ' + (o.why || ''), { kind: 'err', ms: 7000 }) }
  } else if (prev && prev.eta !== o.eta && o.status === 'accepted') toast('Новое время: заказ будет готов ' + whenTxt(o.eta))
  G.keepScroll = true
  if (!topSheet()) render(); else { render() }
}
async function subscribe() {
  if (G.subs || !G.me) return
  G.subs = true
  try {
    await pb.collection('orders').subscribe('*', onOrderEvent)
    await pb.collection('customers').subscribe(G.me.id, (e) => { if (e.action !== 'delete') { G.me = e.record; G.keepScroll = true; render() } })
  } catch (_) { G.subs = false }
}

/* ======================= Действия ======================= */
scope('g', {
  tab: (el) => { G.tab = el.dataset.v; haptic(); render(); document.querySelector('.view.on').scrollTop = 0 },
  cat: (el) => { G.cat = el.dataset.v; haptic(); render() },
  item: (el) => itemSheet(el.dataset.id),
  cart: () => cartSheet(),
  retry: async () => { await loadMenu(); render() },
  cancel: async (el) => {
    if (!(await confirmDlg('Отменить заказ?', 'Кофейня ещё не начала готовить — отмена бесплатна.', 'Отменить заказ', true))) return
    try { upsertOrder(await pb.send('/api/astord/c/cancel', { method: 'POST', body: { id: el.dataset.id } })); haptic(); toast('Заказ отменён'); render() } catch (e) { toast(errText(e), { kind: 'err' }) }
  },
  repeat: (el) => {
    const o = G.orders.find((x) => x.id === el.dataset.id)
    if (!o) return
    let added = 0, missed = 0
    for (const i of o.items || []) {
      const it = item(i.p)
      if (!it || it.stop || !sizeOf(it, i.k)) { missed++; continue }
      const sy = i.sy && G.M.syrups.some((s) => s.id === i.sy) ? i.sy : (it.syrReq && G.M.syrups[0] ? G.M.syrups[0].id : '')
      const ex = G.cart.find((c) => c.p === i.p && c.k === i.k && (c.sy || '') === sy)
      if (ex) ex.q = Math.min(10, ex.q + i.q); else G.cart.push({ p: i.p, k: i.k, sy, q: i.q })
      added++
    }
    saveCart()
    if (!added) return toast('Этих позиций сейчас нет в меню', { kind: 'err' })
    G.tab = 'menu'; render(); haptic('success')
    toast(missed ? 'Добавлено в корзину, кроме того, чего сейчас нет' : 'Добавлено в корзину')
    cartSheet()
  },
  pushOn: () => turnOnPush(),
  install: () => installSheet(),
  notify: () => notifySheet(),
  transfer: () => transferSheet(),
  reconsent: () => consentSheet(true),
  docs: () => consentSheet(false),
  keyLogin: async () => {
    const k = await promptDlg('Ключ профиля', 'Скопируйте его на другом устройстве: Профиль → «Открыть профиль на другом устройстве» → «Ключ»', { placeholder: 'abc….xyz' }, 'Войти')
    if (!k) return
    try { await loginKey(k); toast('Профиль открыт'); G.tab = 'orders'; render() } catch (e) { toast(e.status ? errText(e) : 'Ключ не подошёл', { kind: 'err' }) }
  },
  rename: async () => {
    const n = await promptDlg('Ваше имя', 'Так мы позовём вас за заказом', { value: G.me.name || '' }, 'Сохранить')
    if (!n || !n.trim()) return
    try { G.me = await pb.send('/api/astord/c/name', { method: 'POST', body: { name: n.trim() } }); render(); toast('Сохранено') } catch (e) { toast(errText(e), { kind: 'err' }) }
  },
  delete: async () => {
    if (!(await confirmDlg('Удалить мои данные?', 'Имя, номер гостя, история и карта будут удалены. Это нельзя отменить.', 'Удалить', true))) return
    try {
      await disablePush(pushApi()).catch(() => {})
      await pb.send('/api/astord/c/delete', { method: 'POST', body: {} })
      pb.authStore.clear(); safeSet(K + '.key', ''); safeSet(K + '.orders', ''); G.me = null; G.orders = []; G.subs = false
      try { pb.realtime.unsubscribe() } catch (_) {}
      render(); toast('Данные удалены')
    } catch (e) { toast(errText(e), { kind: 'err' }) }
  },
})

/* ======================= Запуск ======================= */
async function boot() {
  installDelegation()
  unlockAudio()
  const dark = window.matchMedia('(prefers-color-scheme: dark)').matches
  const meta = document.querySelector('meta[name="theme-color"]'); if (meta) meta.content = dark ? '#17120f' : '#f6eee4'
  const k = hp.get('k'), openId = hp.get('o')
  if (hp.toString()) history.replaceState(null, '', location.pathname + location.search)
  render()
  const b = document.getElementById('boot'); if (b) b.remove()
  const jobs = [loadMenu()]
  if (k && k !== keyStr()) jobs.push(loginKey(k).then(() => toast('Профиль открыт')).catch(() => toast('Ссылка с ключом не подошла', { kind: 'err' })))
  else jobs.push(refreshMe().then(loadOrders))
  await Promise.all(jobs)
  G.loaded = true
  if (G.me) subscribe()
  G.pushOn = !!(await currentSub()) && Notification.permission === 'granted'
  if (G.pushOn && G.me) refreshPush(pushApi())
  if (openId || active().length) G.tab = 'orders'
  render()
  if (openId) setTimeout(() => { const x = document.getElementById('o-' + openId); if (x) x.scrollIntoView({ block: 'center' }) }, 50)
}
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible') { if (G.reload) location.reload(); return }
  await Promise.all([loadMenu(), G.me ? loadOrders() : null])
  G.keepScroll = true
  if (!topSheet()) render()
})
setInterval(async () => {
  if (document.visibilityState !== 'visible' || !G.me || !active().length) return
  await loadOrders(); G.keepScroll = true; if (!topSheet()) render()
}, 30000)
setInterval(() => { if (document.visibilityState === 'visible' && G.M) { G.keepScroll = true; if (!topSheet()) render() } }, 60000)

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  const had = !!navigator.serviceWorker.controller
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) G.reload = true })
  navigator.serviceWorker.addEventListener('message', (e) => { const d = e.data || {}; if (d.type === 'open') { G.tab = 'orders'; loadOrders().then(render) } })
  navigator.serviceWorker.register('sw.js', { scope: './', updateViaCache: 'none' }).catch((e) => console.warn('SW', e))
}
boot().catch((e) => { console.error(e); toast('Ошибка запуска: ' + (e.message || e), { kind: 'err', ms: 8000 }) })
