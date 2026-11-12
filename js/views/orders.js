// Онлайн-заказы гостей: новые → готовим → готов → выдан (чек через кассу). Пауза приёма, ссылка и QR для гостей.
import { h, raw } from '../ui/dom.js'
import { icon } from '../ui/icons.js'
import { sheet, toast, haptic, confirmDlg, promptDlg, choiceDlg, flashDone } from '../ui/ui.js'
import { rub, ftime, ago, dayKey, num, shareText, plural } from '../core/util.js'
import { payTitle } from '../core/perms.js'
import { ORDER_ST, isActiveOrder, sellOrder } from '../core/model.js'
import { loadQR, qrSvg, qrPoster } from '../ui/qr.js'
import { normServer } from '../core/cloud.js'

// Ссылка для гостей: страница order/ рядом с приложением (+ адрес облака, если сайт и облако на разных адресах)
export function guestLink(S) {
  const base = new URL('order/', location.href.split('#')[0]).href
  const cfg = window.ASTORD_CONFIG || {}
  const siteServer = cfg.server ? normServer(cfg.server) : location.origin
  return siteServer === S.acc.server ? base : base + '#s=' + encodeURIComponent(S.acc.server)
}

const RANK = { new: 0, accepted: 1, ready: 2 }
function sortActive(a, b) {
  return (RANK[a.status] - RANK[b.status]) ||
    (a.status === 'accepted' ? (a.eta || a.at) - (b.eta || b.at) : a.status === 'ready' ? (a.rdy || 0) - (b.rdy || 0) : a.ts - b.ts)
}
const whenTxt = (o) => (o.asap ? 'как можно скорее' : 'к ' + ftime(o.at) + (dayKey(o.at) !== dayKey() ? ' (завтра)' : ''))
export const newOrders = (S) => S.orders().filter((o) => o.status === 'new')

// Принимаем заказы прямо сейчас?
export function acceptState(S) {
  const o = S.settings.orders
  if (!S.mod('orders')) return { open: false, txt: 'Онлайн-заказы выключены', cls: 'off' }
  if (S.shopState.pause) return { open: false, txt: 'На паузе — гости не могут оформить заказ', cls: 'off' }
  const now = new Date(), m = now.getHours() * 60 + now.getMinutes()
  const hm = (s) => { const x = /^(\d{1,2}):(\d{2})$/.exec(s || ''); return x ? +x[1] * 60 + +x[2] : null }
  const f = hm(o.from), t = hm(o.to)
  if (f === null || t === null || m < f || m > t - 5) return { open: false, txt: 'Нерабочее время · приём ' + o.from + '–' + o.to + (o.ahead ? ', заказать заранее можно' : ''), cls: 'idle' }
  return { open: true, txt: 'Принимаем заказы · до ' + o.to, cls: 'on' }
}

function card(S, o) {
  const s = ORDER_ST[o.status] || ORDER_ST.new
  const now = Date.now()
  const late = o.status === 'new' && now - o.ts > (num(S.settings.orders.alert) || 3) * 60000
  const due = o.status === 'accepted' && o.eta && now > o.eta
  const can = S.can('orders')
  const g = S.guest(o.cust)
  const when = o.status === 'accepted' ? 'будет готов к ' + ftime(o.eta || o.at) : o.status === 'ready' ? 'готов с ' + ftime(o.rdy) + ' · ждёт гостя' : whenTxt(o)
  return h`<div class="ord ${o.status} ${late ? 'late' : ''}">
    <div class="ord-top">
      <div class="ord-num">${o.num}</div>
      <div class="grow">
        <button class="ord-name" data-a="guest" data-id="${o.cust}">${o.name || 'Гость'}${g && g.no ? h` <span class="sub">№ ${g.no}</span>` : ''}</button>
        <div class="sub">${o.cn > 1 ? o.cn + '-й заказ' : 'первый заказ'} · ${ago(o.ts)}${g && g.ns ? h` · <span class="warn-t">не забирал ${g.ns} ${plural(g.ns, 'раз', 'раза', 'раз')}</span>` : ''}</div>
      </div>
      <span class="tag ${s.cls}">${s.t}</span>
    </div>
    <div class="ord-when ${due || late ? 'warn-t' : ''}">${icon('timer')}<span>${when} · ${o.togo ? 'с собой' : 'в зале'}</span></div>
    <div class="ord-items">${(o.items || []).map((i) => h`<div class="ord-it"><b>${i.q}×</b><span>${i.n}${i.syn ? h` <i>+ ${i.syn}</i>` : ''}</span></div>`)}</div>
    ${o.note ? h`<div class="ord-note">${icon('info')}<span>${o.note}</span></div>` : ''}
    <div class="ord-foot">
      <span class="ord-sum">${rub(o.sum)}${o.gift ? h` <span class="tag good">подарок −${rub(o.disc)}</span>` : ''}</span>
      ${!can ? '' : o.status === 'new' ? h`<button class="btn sec" data-a="reject" data-id="${o.id}">Отклонить</button><button class="btn" data-a="accept" data-id="${o.id}" data-once>Принять</button>`
        : o.status === 'accepted' ? h`<button class="hbtn" data-a="more" data-id="${o.id}" aria-label="Ещё">${icon('more')}</button><button class="btn" data-a="ready" data-id="${o.id}" data-once>${icon('check')} Готово</button>`
          : h`<button class="hbtn" data-a="more" data-id="${o.id}" aria-label="Ещё">${icon('more')}</button><button class="btn" data-a="issue" data-id="${o.id}">Выдать</button>`}
    </div>
  </div>`
}

function histRow(S, o) {
  const s = ORDER_ST[o.status] || {}
  return h`<button class="row nav" data-a="guest" data-id="${o.cust}"><span class="ord-num sm">${o.num}</span>
    <span class="main"><span class="t">${o.name || 'Гость'} · ${rub(o.sum)}</span>
    <span class="s">${(o.items || []).map((i) => i.n + (i.q > 1 ? ' ×' + i.q : '')).join(', ')}</span>
    <span class="s">${o.status === 'cancelled' ? (o.why || 'Отменён') + (o.cby === 'cust' ? '' : '') : s.t + (o.fin ? ' в ' + ftime(o.fin) : '') + (o.pay ? ' · ' + payTitle(o.pay) : '')}</span></span>
    <span class="tag ${s.cls || ''}">${s.t}</span></button>`
}

export default {
  id: 'orders',
  title: 'Заказы',
  deps: ['orders', 'customers', 'settings'],
  tick: 30000,

  head(S) {
    return h`<button class="hbtn" data-a="link" aria-label="Ссылка для гостей">${icon('qr')}</button>${S.isOwner ? h`<button class="hbtn" data-a="setup" aria-label="Настройки заказов">${icon('gear')}</button>` : ''}`
  },

  render(S, V) {
    V.tab = V.tab || 'active'
    const all = S.orders()
    const active = all.filter(isActiveOrder).sort(sortActive)
    const today = dayKey()
    const hist = all.filter((o) => !isActiveOrder(o) && dayKey(o.fin || o.ts) === today).sort((a, b) => (b.fin || b.ts) - (a.fin || a.ts))
    const st = acceptState(S)
    const cnt = { new: 0, accepted: 0, ready: 0 }
    for (const o of active) cnt[o.status]++
    return h`<div class="pad">
      <div class="ord-state ${st.cls}">
        <span class="dot ${st.open ? 'live' : ''}"></span><span class="grow">${st.txt}</span>
        ${S.can('orders') ? h`<label class="ord-pause"><span>Пауза</span><input type="checkbox" class="switch" data-i="pause" ${S.shopState.pause ? 'checked' : ''}></label>` : ''}
      </div>
      <div class="seg">
        <button class="${V.tab === 'active' ? 'on' : ''}" data-a="tab" data-v="active">Активные${active.length ? ' · ' + active.length : ''}</button>
        <button class="${V.tab === 'hist' ? 'on' : ''}" data-a="tab" data-v="hist">Сегодня${hist.length ? ' · ' + hist.length : ''}</button>
      </div>
      ${V.tab === 'active' ? h`
        ${active.length ? h`<div class="ord-sum-line">${cnt.new ? h`<span class="tag bad">новых ${cnt.new}</span>` : ''}${cnt.accepted ? h`<span class="tag warn">готовим ${cnt.accepted}</span>` : ''}${cnt.ready ? h`<span class="tag good">ждут гостя ${cnt.ready}</span>` : ''}</div>
          <div class="ord-list">${active.map((o) => card(S, o))}</div>`
          : h`<div class="empty">${icon('bell')}<div><b>Активных заказов нет</b></div><div class="sub">Как только гость оформит заказ, он появится здесь со звуком и уведомлением.</div>
            <button class="btn sec" data-a="link">${icon('qr')} Ссылка и QR для гостей</button></div>`}`
        : hist.length ? h`<div class="list">${hist.map((o) => histRow(S, o))}</div>` : h`<div class="empty">${icon('history')}<div>Сегодня выданных и отменённых заказов пока нет</div></div>`}
    </div>`
  },

  actions: {
    tab: (el, S, V) => { V.tab = el.dataset.v; haptic(); window.App.refresh() },
    pause: async (el, S) => {
      const on = el.checked
      if (on && !(await confirmDlg('Поставить на паузу?', 'Гости не смогут оформить новый заказ, пока пауза включена. Уже принятые заказы останутся.', 'На паузу'))) { el.checked = false; return }
      await S.update('settings', 'shopstate000000', { data: Object.assign({}, S.shopState, { pause: on }) })
      haptic('success'); toast(on ? 'Приём заказов на паузе' : 'Снова принимаем заказы')
    },
    accept: async (el, S) => {
      const o = S.order(el.dataset.id)
      if (!o || o.status !== 'new') return
      const eta = Math.max(o.at || 0, Date.now() + (num(S.settings.orders.prep) || 10) * 60000)
      await S.update('orders', o.id, { status: 'accepted', eta })
      haptic('success'); toast('Заказ № ' + o.num + ' принят · гостю придёт уведомление', { action: { label: 'Время', fn: () => etaSheet(S, o.id) } })
    },
    ready: async (el, S) => {
      const o = S.order(el.dataset.id)
      if (!o || o.status !== 'accepted') return
      await S.update('orders', o.id, { status: 'ready' })
      haptic('success'); toast('Готов · гостю отправлено «Заберите заказ»')
    },
    reject: async (el, S) => {
      const o = S.order(el.dataset.id)
      if (!o) return
      const why = await reasonDlg('Отклонить заказ № ' + o.num + '?')
      if (!why) return
      await S.update('orders', o.id, { status: 'cancelled', why })
      haptic(); toast('Заказ отклонён · гостю придёт уведомление')
    },
    more: async (el, S) => {
      const o = S.order(el.dataset.id)
      if (!o) return
      const opts = o.status === 'accepted'
        ? [{ label: 'Изменить время готовности', value: 'eta' }, { label: 'Отменить заказ', value: 'cancel', cls: 'danger' }]
        : [{ label: 'Вернуть в «Готовим»', value: 'back' }, { label: 'Гость не пришёл', value: 'noshow', cls: 'danger' }]
      const v = await choiceDlg('Заказ № ' + o.num, o.name || '', opts)
      if (v === 'eta') return etaSheet(S, o.id)
      if (v === 'back') { await S.update('orders', o.id, { status: 'accepted' }); return }
      if (v === 'cancel') {
        const why = await reasonDlg('Отменить заказ № ' + o.num + '?')
        if (why) { await S.update('orders', o.id, { status: 'cancelled', why }); toast('Заказ отменён') }
      }
      if (v === 'noshow' && await confirmDlg('Гость не пришёл?', 'Заказ закроется без чека и отметится в карточке гостя.', 'Закрыть', true)) {
        await S.update('orders', o.id, { status: 'cancelled', noshow: true, why: 'Не забрали' }); toast('Заказ закрыт')
      }
    },
    issue: (el, S) => issueSheet(S, el.dataset.id),
    guest: async (el, S) => {
      if (!el.dataset.id || !S.can('clients')) return
      const { guestSheet } = await import('./guests.js')
      guestSheet(S, el.dataset.id)
    },
    link: (el, S) => linkSheet(S),
    setup: async (el, S) => { const m = await import('./settings.js'); m.ordersSheet(S) },
  },
}

async function reasonDlg(title) {
  const v = await choiceDlg(title, 'Гость увидит причину в уведомлении', [
    { label: 'Нет ингредиентов', value: 'Закончились ингредиенты — простите!' },
    { label: 'Скоро закрываемся', value: 'Скоро закрываемся, не успеем приготовить' },
    { label: 'Слишком много заказов', value: 'Сейчас слишком много заказов — не успеваем' },
    { label: 'Другая причина…', value: '__other' },
  ])
  if (v !== '__other') return v
  const t = await promptDlg('Причина', 'Коротко — гость увидит её', { placeholder: 'Например, сломалась кофемашина' }, 'Отправить')
  return t ? t.trim() : null
}

function etaSheet(S, id) {
  const sh = sheet({
    title: 'Когда будет готов?',
    render: () => {
      const o = S.order(id)
      if (!o) return ''
      const base = Math.max(Date.now(), o.eta || 0)
      return h`<p class="hint">Сейчас: к ${ftime(o.eta || o.at)}. Гостю придёт уведомление с новым временем.</p>
        <div class="chips wrap">${[5, 10, 15, 20, 30].map((m) => h`<button class="chip" data-a="set" data-v="${Date.now() + m * 60000}">через ${m} мин</button>`)}</div>
        <div class="chips wrap">${[5, 10].map((m) => h`<button class="chip" data-a="set" data-v="${base + m * 60000}">ещё +${m} мин</button>`)}</div>`
    },
    actions: {
      set: async (el) => { await S.update('orders', id, { eta: Math.round(+el.dataset.v) }); sh.close(); haptic('success'); toast('Время обновлено · гость получит уведомление') },
    },
  })
}

function issueSheet(S, id) {
  const st = { pay: S.prefs.pay || (S.settings.pay || [])[1] || 'card' }
  const sh = sheet({
    title: () => { const o = S.order(id); return o ? 'Выдать заказ № ' + o.num : 'Заказ' },
    render: () => {
      const o = S.order(id)
      if (!o) return h`<div class="empty">Заказ не найден</div>`
      if (o.status !== 'ready' && o.status !== 'accepted' && o.status !== 'new') return h`<div class="empty">${icon('check')}<div>Заказ уже ${o.status === 'done' ? 'выдан' : 'закрыт'}</div></div>`
      const pays = S.settings.pay || ['cash', 'card', 'transfer']
      return h`<div class="list">${(o.items || []).map((i) => h`<div class="row"><span class="main"><span class="t">${i.n}</span>${i.syn ? h`<span class="s">${i.syn}</span>` : ''}</span><span class="sub">${i.q} × ${rub(i.pr)}</span><b class="end">${rub(i.q * i.pr)}</b></div>`)}
        ${o.gift ? h`<div class="row"><span class="main"><span class="t">Подарок по карте гостя</span></span><b class="end good-t">−${rub(o.disc)}</b></div>` : ''}</div>
        <div class="list-title">Оплата</div>
        <div class="seg pay">${pays.map((k) => h`<button class="${st.pay === k ? 'on' : ''}" data-a="pay" data-v="${k}">${icon(k === 'cash' ? 'cash' : k === 'card' ? 'card' : 'phone')} ${payTitle(k)}</button>`)}</div>
        <div class="sum-line"><span>Итого</span><b>${rub(o.sum)}</b></div>
        <button class="btn big full" data-a="go" data-once>Выдать и пробить ${rub(o.sum)}</button>
        <p class="hint">Пробьётся обычный чек${S.mod('stock') ? ', склад спишется по тех. картам' : ''}. Если гость заплатил онлайн-переводом — выберите «Перевод».</p>`
    },
    actions: {
      pay: (el, sh) => { st.pay = el.dataset.v; haptic(); sh.update() },
      go: async (el, sh) => {
        const o = S.order(id)
        if (!o) return
        await sellOrder(S, o, st.pay)
        sh.close(); haptic('success'); flashDone('Выдан · ' + rub(o.sum))
      },
    },
  })
  return sh
}

export async function linkSheet(S) {
  const url = guestLink(S)
  let svg = ''
  try { await loadQR(); svg = qrSvg(url) } catch (_) {}
  sheet({
    title: 'Ссылка для гостей',
    render: () => h`<div class="invite-card">
        ${svg ? h`<div class="qr">${raw(svg)}</div>` : ''}
        <div class="sub">Гость наводит камеру или открывает ссылку, пишет имя и заказывает. Вы видите заказ здесь.</div>
        <div class="link-box">${url}</div>
      </div>
      <div class="btns"><button class="btn sec" data-a="copy">${icon('copy')} Копировать</button><button class="btn sec" data-a="share">${icon('share')} Поделиться</button></div>
      <button class="btn full" data-a="poster">${icon('image')} Плакат с QR для стойки</button>
      <p class="hint">Плакат — картинка А5: распечатайте и поставьте у кассы или на столики. Повесьте ссылку в Instagram, 2ГИС и Яндекс Картах — гости будут заказывать заранее.</p>
      ${!S.mod('orders') ? h`<p class="hint warn-t">Онлайн-заказы сейчас выключены — гость увидит меню, но не сможет заказать.</p>` : ''}`,
    actions: {
      copy: async () => { try { await navigator.clipboard.writeText(url); toast('Ссылка скопирована') } catch (_) { toast(url, { ms: 6000 }) } },
      share: async () => { const r = await shareText(S.settings.name + ' — заказ онлайн', url); if (r === 'copied') toast('Ссылка скопирована') },
      poster: async () => {
        try {
          await loadQR()
          const blob = await qrPoster({ title: S.settings.name, line1: 'Закажите заранее — заберите без очереди', line2: 'Наведите камеру на код', url })
          const file = new File([blob], 'qr-zakaz.png', { type: 'image/png' })
          if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file], title: 'QR для заказа' }) } catch (_) {} return }
          const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'qr-zakaz.png'; document.body.appendChild(a); a.click()
          setTimeout(() => { URL.revokeObjectURL(a.href); a.remove() }, 2000)
          toast('Картинка сохранена в «Загрузки»')
        } catch (_) { toast('Не получилось создать картинку', { kind: 'err' }) }
      },
    },
  })
}
