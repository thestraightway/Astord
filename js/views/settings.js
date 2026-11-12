// Настройки: профиль, внешний вид, нижнее меню, блокировка, функции кофейни, данные, облако.
import { h } from '../ui/dom.js'
import { icon } from '../ui/icons.js'
import { sheet, toast, haptic, confirmDlg, promptDlg, alertDlg } from '../ui/ui.js'
import { colorFor, initials, COLORS, download, num, today } from '../core/util.js'
import { SECTIONS, MODULES, MODULE_GROUPS, PAY_TYPES, payTitle, DEFAULT_SETTINGS, ORDER_DEFAULTS, moduleTitle } from '../core/perms.js'
import { pushStatus, currentSub, enablePush, disablePush, pushWhyText } from '../core/push.js'
import { chime } from '../core/sound.js'
import { Accounts } from '../core/accounts.js'
import { humanError } from '../core/cloud.js'
import { hasLegacy, legacyRecords } from '../core/legacy.js'

const DEFAULT_CONSENT = 'Я соглашаюсь, что кофейня хранит в приложении учёта моё имя и логин, чтобы организовать работу: смены, продажи, задачи. Данные не передаются третьим лицам. Я могу попросить владельца удалить их в любой момент.'
const VERSION = () => window.ASTORD_VERSION || 'dev'

export default {
  id: 'settings',
  title: 'Настройки',
  deps: ['settings', 'users'],

  render(S, V) {
    const me = S.me, p = S.prefs, acc = Accounts.get(S.acc.key) || {}
    const tabs = S.tabs().map((id) => SECTIONS.find((x) => x.id === id).t).join(', ')
    const set = S.settings
    return h`<div class="pad">
      <button class="me-card tap" data-a="profile"><div class="ava lg" style="background:${me.color || colorFor(me.name)}">${initials(me.name)}</div>
        <div class="grow"><div class="me-name">${me.name}</div><div class="sub">${S.solo ? 'Без облака, на этом устройстве' : (me.title || '') + ' · ' + (me.username || '')}</div></div>${icon('right', 'chev')}</button>

      <div class="list-title">Для меня</div>
      <div class="list">
        <div class="row stack"><span class="row-ic">${icon('sun')}</span><span class="main"><span class="t">Тема</span></span>
          <div class="seg mini">${[['auto', 'Авто'], ['light', 'Светлая'], ['dark', 'Тёмная']].map(([k, t]) => h`<button class="${p.theme === k ? 'on' : ''}" data-a="pref" data-k="theme" data-v="${k}">${t}</button>`)}</div></div>
        <div class="row stack"><span class="row-ic">${icon('grid')}</span><span class="main"><span class="t">Плитки на кассе</span></span>
          <div class="seg mini">${[['s', 'Мелкие'], ['m', 'Средние'], ['l', 'Крупные']].map(([k, t]) => h`<button class="${(p.tile || 'm') === k ? 'on' : ''}" data-a="pref" data-k="tile" data-v="${k}">${t}</button>`)}</div></div>
        <button class="row nav" data-a="tabs"><span class="row-ic">${icon('list')}</span><span class="main"><span class="t">Нижнее меню</span><span class="s">${tabs}</span></span>${icon('right', 'chev')}</button>
        ${S.can('sell') ? h`<div class="row stack"><span class="row-ic">${icon('card')}</span><span class="main"><span class="t">Оплата по умолчанию</span></span>
          <div class="seg mini">${(set.pay || ['cash', 'card', 'transfer']).map((k) => h`<button class="${(p.pay || 'card') === k ? 'on' : ''}" data-a="pref" data-k="pay" data-v="${k}">${payTitle(k)}</button>`)}</div></div>` : ''}
        <label class="row switch-row"><span class="row-ic">${icon('phone')}</span><span class="main"><span class="t">Вибрация при нажатиях</span></span><input type="checkbox" class="switch" data-i="haptic" ${p.haptic !== false ? 'checked' : ''}></label>
      </div>

      <div class="list-title">Это устройство</div>
      <div class="list">
        ${!S.solo && S.can('orders') && S.mod('orders') ? h`<button class="row nav" data-a="notify"><span class="row-ic">${icon('bell')}</span><span class="main"><span class="t">Уведомления и звук</span><span class="s">${notifyLabel(S)}</span></span>${icon('right', 'chev')}</button>` : ''}
        <button class="row nav" data-a="pin"><span class="row-ic">${icon('lock')}</span><span class="main"><span class="t">PIN-код</span><span class="s">${acc.pin ? 'Включён · блокировка через ' + lockLabel(acc.lockAfter) : 'Выключен — удобно, если телефон общий'}</span></span>${icon('right', 'chev')}</button>
        <button class="row nav" data-a="accounts"><span class="row-ic">${icon('users')}</span><span class="main"><span class="t">Аккаунты на устройстве</span><span class="s">${Accounts.list().length} · можно быстро переключаться</span></span>${icon('right', 'chev')}</button>
      </div>

      ${S.isOwner ? h`<div class="list-title">Кофейня</div>
      <div class="list">
        <button class="row nav" data-a="modules"><span class="row-ic">${icon('spark')}</span><span class="main"><span class="t">Функции</span><span class="s">${modulesLabel(S)}</span></span>${icon('right', 'chev')}</button>
        <button class="row nav" data-a="shop"><span class="row-ic">${icon('cup')}</span><span class="main"><span class="t">${set.name}</span><span class="s">Название, сироп по умолчанию${S.mod('stock') ? ', склад' : ''}</span></span>${icon('right', 'chev')}</button>
        ${!S.solo ? h`<button class="row nav" data-a="orders"><span class="row-ic">${icon('bell')}</span><span class="main"><span class="t">Онлайн-заказы гостей</span><span class="s">${S.mod('orders') ? 'Включены · ' + set.orders.from + '–' + set.orders.to : 'Выключены — гости не могут заказать'}</span></span>${icon('right', 'chev')}</button>
        <button class="row nav" data-a="loyalty"><span class="row-ic">${icon('gift')}</span><span class="main"><span class="t">Карта гостя</span><span class="s">${S.mod('loyalty') ? 'Каждый ' + set.loyalty.every + '-й напиток в подарок' : 'Выключена'}</span></span>${icon('right', 'chev')}</button>
        <button class="row nav" data-a="gconsent"><span class="row-ic">${icon('shield')}</span><span class="main"><span class="t">Согласие гостей</span><span class="s">${set.guestConsent.on ? (set.guestConsent.operator ? 'Включено · ' + set.guestConsent.operator : 'Включено · укажите, от чьего имени') : 'Выключено'}</span></span>${icon('right', 'chev')}</button>
        <button class="row nav" data-a="consent"><span class="row-ic">${icon('users')}</span><span class="main"><span class="t">Согласие сотрудников</span><span class="s">${set.consent && set.consent.on ? 'Показывается новым сотрудникам' : 'Выключено'}</span></span>${icon('right', 'chev')}</button>` : ''}
      </div>` : ''}

      ${S.solo ? h`<div class="list-title">Облако</div><div class="list">
        <button class="row nav" data-a="toCloud"><span class="row-ic">${icon('cloud')}</span><span class="main"><span class="t">Подключить облако и команду</span><span class="s">Перенести всё в облако кофейни и пригласить сотрудников</span></span>${icon('right', 'chev')}</button></div>` : ''}

      <div class="list-title">Данные</div>
      <div class="list">
        ${S.isOwner || S.solo ? h`<button class="row nav" data-a="backup"><span class="row-ic">${icon('download')}</span><span class="main"><span class="t">Скачать резервную копию</span><span class="s">Все данные одним файлом</span></span>${icon('right', 'chev')}</button>` : ''}
        ${S.solo ? h`<button class="row nav" data-a="restore"><span class="row-ic">${icon('upload')}</span><span class="main"><span class="t">Восстановить из копии</span></span>${icon('right', 'chev')}</button>` : ''}
        ${S.solo && hasLegacy() ? h`<button class="row nav" data-a="legacy"><span class="row-ic">${icon('history')}</span><span class="main"><span class="t">Перенести из прошлой версии</span><span class="s">Найдены данные первой версии приложения</span></span>${icon('right', 'chev')}</button>` : ''}
        ${S.isOwner ? h`<button class="row nav" data-a="recompute"><span class="row-ic">${icon('sync')}</span><span class="main"><span class="t">Пересчитать склад и отчёты</span><span class="s">Если цифры выглядят странно</span></span>${icon('right', 'chev')}</button>` : ''}
      </div>

      <div class="list">
        <button class="row danger" data-a="logout"><span class="row-ic">${icon('logout')}</span><span class="main"><span class="t">${S.solo ? 'Удалить данные с устройства' : 'Выйти из аккаунта'}</span></span></button>
      </div>
      <p class="hint center">ASTORD · версия ${VERSION()}${S.solo ? '' : ' · ' + S.acc.server.replace(/^https?:\/\//, '')}</p>
    </div>`
  },

  actions: {
    pref: async (el, S) => { await S.setPrefs({ [el.dataset.k]: el.dataset.v }); haptic() },
    haptic: async (el, S) => { await S.setPrefs({ haptic: el.checked }) },
    profile: (el, S) => profileSheet(S),
    tabs: (el, S) => tabsSheet(S),
    pin: (el, S) => pinSheet(S),
    accounts: () => window.App.meSheet(),
    shop: (el, S) => shopSheet(S),
    modules: (el, S) => modulesSheet(S),
    consent: (el, S) => consentSheet(S),
    orders: (el, S) => ordersSheet(S),
    loyalty: (el, S) => loyaltySheet(S),
    gconsent: (el, S) => guestConsentSheet(S),
    notify: (el, S) => notifySheet(S),
    toCloud: async (el, S) => {
      const ok = await confirmDlg('Подключить облако', 'Понадобится свой сервер (см. инструкцию). Все данные с этого устройства перенесутся в облако, а вы станете владельцем.', 'Продолжить')
      if (!ok) return
      const { Start } = await import('./start.js')
      window.App.close()
      Start.show('cloud', { adding: true })
    },
    backup: async (el, S) => {
      let data
      if (S.solo) { data = {}; for (const c of ['settings', 'products', 'costs', 'ingredients', 'sales', 'moves', 'expenses', 'shifts', 'tasks']) data[c] = await S.store.allFromDB(c) }
      else { toast('Собираем данные…'); try { data = await S.backend.exportAll() } catch (e) { return toast(humanError(e), { kind: 'err' }) } }
      download(`astord-backup-${today()}.json`, JSON.stringify({ app: 'astord', v: 2, ts: Date.now(), data }))
      toast('Копия сохранена в «Загрузки»')
    },
    restore: (el, S) => {
      const inp = document.createElement('input')
      inp.type = 'file'; inp.accept = '.json,application/json'
      inp.onchange = async () => {
        const f = inp.files[0]; if (!f) return
        let j
        try { j = JSON.parse(await f.text()) } catch (_) { return toast('Это не файл копии', { kind: 'err' }) }
        if (!j || j.app !== 'astord' || !j.data) return toast('Это не файл копии ASTORD', { kind: 'err' })
        if (!(await confirmDlg('Восстановить из копии?', 'Текущие данные на устройстве будут заменены данными из файла.', 'Восстановить', true))) return
        for (const c of Object.keys(j.data)) { if (!S.store.mem[c]) continue; await S.store.clear(c); await S.store.put(c, j.data[c]) }
        await S.backend.rebuildAll()
        toast('Данные восстановлены')
      }
      inp.click()
    },
    legacy: async (el, S) => {
      if (!(await confirmDlg('Перенести из прошлой версии?', 'Меню, остатки и чеки из первой версии добавятся к текущим данным.', 'Перенести'))) return
      const d = legacyRecords('solo')
      for (const c of ['ingredients', 'products', 'costs', 'tasks', 'sales', 'moves', 'expenses']) if (d[c] && d[c].length) await S.store.put(c, d[c])
      await S.backend.rebuildAll(); toast('Данные перенесены')
    },
    recompute: async (el, S) => {
      if (!(await confirmDlg('Пересчитать?', 'Склад и отчёты будут посчитаны заново по всем чекам и движениям. Это безопасно.', 'Пересчитать'))) return
      try {
        if (S.solo) await S.backend.rebuildAll()
        else { await S.backend.call('/api/astord/recompute'); await S.store.setMeta('sync:days', ''); await S.store.setMeta('sync:stock', ''); await S.backend.sync('recompute') }
        toast('Готово')
      } catch (e) { toast(humanError(e), { kind: 'err' }) }
    },
    logout: (el, S) => window.App.logout(true),
  },
}

const lockLabel = (m) => (m == null ? '5 мин' : m === 0 ? 'сразу' : m >= 9999 ? 'только вручную' : m + ' мин')

function profileSheet(S) {
  const me = S.me
  const st = { name: me.name, color: me.color || colorFor(me.name) }
  sheet({
    title: 'Профиль',
    head: () => h`<button class="btn sm" data-a="save">Сохранить</button>`,
    render: () => h`
      <div class="center"><div class="ava xl" style="background:${st.color}">${initials(st.name)}</div></div>
      <div class="field"><label>Имя</label><input value="${st.name}" data-i="name" maxlength="40"></div>
      <div class="colors">${COLORS.map((c) => h`<button class="color ${st.color === c ? 'on' : ''}" style="background:${c}" data-a="color" data-v="${c}"></button>`)}</div>
      ${!S.solo ? h`<div class="list"><button class="row nav" data-a="pass">${icon('key')}<span class="main"><span class="t">Сменить пароль</span></span>${icon('right', 'chev')}</button></div>` : ''}`,
    actions: {
      name: (el) => { st.name = el.value },
      color: (el, sh) => { st.color = el.dataset.v; sh.update() },
      pass: async () => {
        const old = await promptDlg('Текущий пароль', '', { type: 'password' }, 'Дальше'); if (!old) return
        const p1 = await promptDlg('Новый пароль', S.isOwner ? 'Минимум 8 символов' : 'Минимум 6 символов', { type: 'password' }, 'Дальше'); if (!p1) return
        const p2 = await promptDlg('Повторите новый пароль', '', { type: 'password' }, 'Сменить'); if (!p2) return
        if (p1 !== p2) return toast('Пароли не совпадают', { kind: 'err' })
        try { await S.backend.changeMyPassword(old, p1); toast('Пароль изменён') } catch (e) { toast(humanError(e), { kind: 'err' }) }
      },
      save: async (el, sh) => {
        const name = (st.name || '').trim()
        if (!name) return toast('Введите имя', { kind: 'err' })
        if (S.solo) { Accounts.update(S.acc.key, { name, color: st.color }); S.acc.name = name; S.acc.color = st.color; S.emit(new Set(['users'])) }
        else { await S.update('users', S.me.id, { name, color: st.color }); Accounts.update(S.acc.key, { name, color: st.color }) }
        sh.close(); toast('Сохранено')
      },
    },
  })
}

function tabsSheet(S) {
  const avail = S.sections().filter((x) => x.id !== 'settings')
  const st = { sel: S.tabs().slice(), start: S.prefs.start || '' }
  sheet({
    title: 'Нижнее меню',
    head: () => h`<button class="btn sm" data-a="save">Готово</button>`,
    render: () => h`<p class="hint">Выберите до 4 разделов — в том порядке, в каком они будут внизу. Остальное — в «Ещё».</p>
      <div class="list">${avail.map((x) => { const i = st.sel.indexOf(x.id); return h`<button class="row" data-a="t" data-id="${x.id}"><span class="row-ic">${icon(x.icon)}</span><span class="main"><span class="t">${x.t}</span></span>${i >= 0 ? h`<span class="order-n">${i + 1}</span>` : h`<span class="order-n off"></span>`}</button>` })}</div>
      <div class="list-title">Открывать при запуске</div>
      <div class="chips wrap"><button class="chip ${!st.start ? 'on' : ''}" data-a="st" data-id="">Первый раздел</button>${avail.map((x) => h`<button class="chip ${st.start === x.id ? 'on' : ''}" data-a="st" data-id="${x.id}">${x.t}</button>`)}</div>`,
    actions: {
      t: (el, sh) => { const id = el.dataset.id, i = st.sel.indexOf(id); if (i >= 0) st.sel.splice(i, 1); else if (st.sel.length < 4) st.sel.push(id); else toast('Максимум 4 раздела'); haptic(); sh.update() },
      st: (el, sh) => { st.start = el.dataset.id; sh.update() },
      save: async (el, sh) => { if (!st.sel.length) return toast('Выберите хотя бы один раздел', { kind: 'err' }); await S.setPrefs({ tabs: st.sel, start: st.start }); sh.close(); window.App.renderNav() },
    },
  })
}

function pinSheet(S) {
  const key = S.acc.key
  sheet({
    title: 'PIN-код',
    render: () => {
      const acc = Accounts.get(key) || {}
      return h`<p class="hint">PIN спрашивается при открытии приложения. Удобно, если телефон или планшет общий — каждый входит под собой.</p>
        <div class="list">
          <button class="row nav" data-a="set">${icon('lock')}<span class="main"><span class="t">${acc.pin ? 'Сменить PIN' : 'Включить PIN'}</span></span>${icon('right', 'chev')}</button>
          ${acc.pin ? h`<button class="row danger" data-a="off"><span class="main"><span class="t">Выключить PIN</span></span></button>` : ''}
        </div>
        ${acc.pin ? h`<div class="list-title">Блокировать, если приложение свёрнуто дольше</div>
        <div class="chips wrap">${[[0, 'сразу'], [1, '1 мин'], [5, '5 мин'], [15, '15 мин'], [60, '1 час'], [9999, 'только вручную']].map(([m, t]) => h`<button class="chip ${(acc.lockAfter ?? 5) === m ? 'on' : ''}" data-a="after" data-v="${m}">${t}</button>`)}</div>` : ''}`
    },
    actions: {
      set: async (el, sh) => {
        const p1 = await promptDlg('Новый PIN', '4 цифры', { type: 'password', mode: 'numeric' }); if (p1 === null) return
        if (!/^\d{4}$/.test(p1)) return toast('Нужно ровно 4 цифры', { kind: 'err' })
        const p2 = await promptDlg('Повторите PIN', '', { type: 'password', mode: 'numeric' }); if (p2 === null) return
        if (p1 !== p2) return toast('PIN не совпадает', { kind: 'err' })
        await Accounts.setPin(key, p1); sh.update(); window.App.refresh(); toast('PIN включён')
      },
      off: async (el, sh) => { await Accounts.setPin(key, null); sh.update(); window.App.refresh(); toast('PIN выключен') },
      after: (el, sh) => { Accounts.update(key, { lockAfter: +el.dataset.v }); sh.update(); window.App.refresh() },
    },
  })
}

async function saveSettings(S, patch) {
  const rec = S.store.get('settings', 'shopsettings000')
  const data = Object.assign({}, (rec && rec.data) || DEFAULT_SETTINGS, patch)
  if (S.solo) { await S.store.put('settings', { id: 'shopsettings000', data }); return }
  if (!rec) return toast('Настройки ещё не загрузились', { kind: 'err' })
  await S.update('settings', 'shopsettings000', { data })
}

function shopSheet(S) {
  const set = S.settings
  const st = { name: set.name, syrupMl: set.syrupMl, lowDays: set.lowDays }
  sheet({
    title: 'Кофейня',
    head: () => h`<button class="btn sm" data-a="save">Сохранить</button>`,
    render: () => h`
      <div class="field"><label>Название</label><input value="${st.name}" data-i="f" data-k="name" maxlength="40"></div>
      <div class="field"><label>Сироп «по желанию», мл на порцию</label><input value="${st.syrupMl}" inputmode="decimal" data-i="f" data-k="syrupMl"></div>
      ${S.mod('stock') ? h`<div class="field"><label>Предупреждать, если запаса меньше чем на, дней</label><input value="${st.lowDays}" inputmode="numeric" data-i="f" data-k="lowDays"></div>` : ''}`,
    actions: {
      f: (el) => { st[el.dataset.k] = el.value },
      save: async (el, sh) => {
        await saveSettings(S, { name: (st.name || '').trim() || 'Кофейня', syrupMl: num(st.syrupMl) || 10, lowDays: num(st.lowDays) || 3 })
        if (S.solo) Accounts.update(S.acc.key, { shop: st.name })
        sh.close(); toast('Сохранено')
      },
    },
  })
}

const modulesLabel = (S) => {
  const on = MODULES.filter((m) => S.mod(m.k))
  const off = MODULES.filter((m) => !S.mod(m.k) && !(m.cloud && S.solo))
  return 'Включено ' + on.length + ' из ' + MODULES.filter((m) => !(m.cloud && S.solo)).length + (off.length && off.length <= 3 ? ' · выкл.: ' + off.map((m) => m.t.toLowerCase()).join(', ') : '')
}

export function modulesSheet(S) {
  const mods = Object.assign({}, S.settings.modules)
  const was = Object.assign({}, mods)
  const isOn = (m) => mods[m.k] !== false && !(m.cloud && S.solo) && !(m.need && mods[m.need] === false)
  sheet({
    title: 'Функции',
    tall: true,
    head: () => h`<button class="btn sm" data-a="save">Сохранить</button>`,
    render: () => h`<p class="hint">Включите только то, чем пользуетесь сейчас, — приложение станет проще для всей команды. Выключение ничего не удаляет: включите снова — всё на месте.</p>
      ${MODULE_GROUPS.map((g) => h`<div class="list-title">${g}</div><div class="list">${MODULES.filter((m) => m.g === g).map((m) => {
        const lockCloud = m.cloud && S.solo, lockNeed = m.need && mods[m.need] === false
        return h`<label class="row switch-row ${lockCloud || lockNeed ? 'off' : ''}"><span class="main"><span class="t">${m.t}</span><span class="s">${m.d}${lockCloud ? ' · нужно облако' : lockNeed ? ' · сначала включите «' + moduleTitle(m.need) + '»' : ''}</span></span>
          <input type="checkbox" class="switch" data-i="m" data-k="${m.k}" ${isOn(m) ? 'checked' : ''} ${lockCloud || lockNeed ? 'disabled' : ''}></label>`
      })}</div>`)}
      ${mods.stock === false && was.stock !== false ? h`<p class="hint warn-t">Склад выключится: чеки перестанут списывать ингредиенты, раздел «Склад» скроется. Остатки и история сохранятся — когда включите снова, сделайте пересчёт (инвентаризацию).</p>` : ''}
      ${mods.stock !== false && was.stock === false ? h`<p class="hint">После включения склада сделайте пересчёт остатков: Склад → Пересчёт. С этого момента каждый чек будет списывать ингредиенты.</p>` : ''}`,
    actions: {
      m: (el, sh) => { mods[el.dataset.k] = el.checked; haptic(); sh.update() },
      save: async (el, sh) => {
        await saveSettings(S, { modules: mods })
        sh.close(); haptic('success'); toast('Сохранено для всей команды')
        if (mods.orders && !was.orders) setTimeout(() => ordersSheet(S, true), 350)
      },
    },
  })
}

/* ======================= Онлайн-заказы ======================= */
const hhmm = (v) => /^\d{1,2}:\d{2}$/.test(v || '') ? v.padStart(5, '0') : null
export function ordersSheet(S, justOn) {
  const o = Object.assign({}, ORDER_DEFAULTS, S.settings.orders)
  const st = { on: S.mod('orders') }
  sheet({
    title: 'Онлайн-заказы',
    tall: true,
    head: () => (S.isOwner ? h`<button class="btn sm" data-a="save">Сохранить</button>` : ''),
    render: () => h`
      ${justOn ? h`<div class="banner">${icon('bell')}<span><b>Онлайн-заказы включены</b><small>Проверьте часы приёма и сохраните. Потом разошлите гостям ссылку или распечатайте QR.</small></span></div>` : ''}
      <label class="row switch-row card-row"><span class="main"><span class="t">Принимать онлайн-заказы</span><span class="s">Гость открывает ссылку, пишет имя, выбирает напитки и время — вы получаете заказ со звуком и уведомлением</span></span><input type="checkbox" class="switch" data-i="on" ${st.on ? 'checked' : ''}></label>
      <div class="list-title">Часы приёма</div>
      <div class="two"><div class="field"><label>С</label><input type="time" value="${o.from}" data-i="f" data-k="from"></div><div class="field"><label>До</label><input type="time" value="${o.to}" data-i="f" data-k="to"></div></div>
      <div class="field"><label>Сколько минут на приготовление (минимум до получения)</label><div class="chips wrap">${[5, 10, 15, 20, 30].map((m) => h`<button class="chip ${+o.prep === m ? 'on' : ''}" data-a="prep" data-v="${m}">${m} мин</button>`)}</div></div>
      <label class="row switch-row card-row"><span class="main"><span class="t">Заказ на завтра</span><span class="s">Можно заранее выбрать время на следующий день</span></span><input type="checkbox" class="switch" data-i="ahead" ${o.ahead ? 'checked' : ''}></label>
      <div class="list-title">Как получить</div>
      <div class="seg">${[['both', 'С собой и в зале'], ['togo', 'Только с собой'], ['here', 'Только в зале']].map(([k, t]) => h`<button class="${(o.togo !== false && o.here !== false ? 'both' : o.here === false ? 'togo' : 'here') === k ? 'on' : ''}" data-a="mode" data-v="${k}">${t}</button>`)}</div>
      <div class="field"><label>Сообщение гостям</label><input value="${o.msg || ''}" data-i="f" data-k="msg" maxlength="160" placeholder="Например: оплата при получении — картой или наличными"><small>Показывается в меню и в корзине</small></div>
      <div class="list-title">Ограничения и напоминания</div>
      <div class="field inline"><label>Активных заказов у одного гостя, не больше</label><input value="${o.maxActive}" inputmode="numeric" data-i="f" data-k="maxActive"></div>
      <div class="field inline"><label>Напомнить команде, если заказ не принят за, мин</label><input value="${o.alert}" inputmode="numeric" data-i="f" data-k="alert"></div>
      <div class="field inline"><label>Напомнить гостю, если не забрал за, мин</label><input value="${o.remind}" inputmode="numeric" data-i="f" data-k="remind"></div>
      <div class="list"><button class="row nav" data-a="link">${icon('qr')}<span class="main"><span class="t">Ссылка, QR и плакат для гостей</span></span>${icon('right', 'chev')}</button>
        <button class="row nav" data-a="gconsent">${icon('shield')}<span class="main"><span class="t">Согласие гостей на обработку данных</span><span class="s">${S.settings.guestConsent.on ? 'Включено' : 'Выключено'}</span></span>${icon('right', 'chev')}</button></div>
      <p class="hint">Цены и наличие гость видит из вашего меню: стоп-лист сразу скрывает напиток. Оплата — при получении: заказ выдаётся кнопкой «Выдать», и пробивается обычный чек.</p>`,
    actions: {
      on: (el) => { st.on = el.checked },
      f: (el) => { o[el.dataset.k] = el.value },
      ahead: (el) => { o.ahead = el.checked },
      prep: (el, sh) => { o.prep = +el.dataset.v; haptic(); sh.update() },
      mode: (el, sh) => { const v = el.dataset.v; o.togo = v !== 'here'; o.here = v !== 'togo'; haptic(); sh.update() },
      link: async () => { const m = await import('./orders.js'); m.linkSheet(S) },
      gconsent: () => guestConsentSheet(S),
      save: async (el, sh) => {
        const from = hhmm(o.from), to = hhmm(o.to)
        if (!from || !to || to <= from) return toast('Проверьте часы приёма: «до» позже, чем «с»', { kind: 'err' })
        const clean = {
          from, to, prep: Math.max(0, Math.min(180, num(o.prep) || 10)), ahead: !!o.ahead, maxActive: Math.max(1, Math.min(10, Math.round(num(o.maxActive)) || 3)),
          togo: o.togo !== false, here: o.here !== false, msg: String(o.msg || '').trim().slice(0, 160), tzo: -new Date().getTimezoneOffset(),
          remind: Math.max(0, Math.round(num(o.remind))), alert: Math.max(0, Math.round(num(o.alert))), slot: num(o.slot) || 5,
        }
        await saveSettings(S, { orders: clean, modules: Object.assign({}, S.settings.modules, { orders: st.on }) })
        sh.close(); haptic('success'); toast(st.on ? 'Онлайн-заказы включены' : 'Сохранено')
      },
    },
  })
}

export function loyaltySheet(S) {
  const l = Object.assign({}, S.settings.loyalty)
  const st = { on: S.mod('loyalty') }
  sheet({
    title: 'Карта гостя',
    head: () => h`<button class="btn sm" data-a="save">Сохранить</button>`,
    render: () => h`
      <label class="row switch-row card-row"><span class="main"><span class="t">Включить карту гостя</span><span class="s">За каждый напиток — штамп. Собрал все — следующий напиток в подарок</span></span><input type="checkbox" class="switch" data-i="on" ${st.on ? 'checked' : ''}></label>
      <div class="field"><label>Подарок за каждый</label><div class="chips wrap">${[5, 6, 7, 8, 10].map((n) => h`<button class="chip ${+l.every === n ? 'on' : ''}" data-a="ev" data-v="${n}">${n}-й напиток</button>`)}</div></div>
      <div class="field"><label>Подарок не дороже, ₽ (0 — любой напиток)</label><input value="${l.max || ''}" inputmode="numeric" data-i="max" placeholder="0"></div>
      <p class="hint">Штампы копятся с онлайн-заказов и с покупок на кассе: гость называет свой номер (он есть в его профиле), бариста вводит его в чеке — «Гость». Подарок списывается там же одной кнопкой.</p>`,
    actions: {
      on: (el) => { st.on = el.checked },
      ev: (el, sh) => { l.every = +el.dataset.v; haptic(); sh.update() },
      max: (el) => { l.max = num(el.value) },
      save: async (el, sh) => {
        await saveSettings(S, { loyalty: { every: +l.every || 7, max: Math.max(0, num(l.max)) }, modules: Object.assign({}, S.settings.modules, { loyalty: st.on }) })
        sh.close(); haptic('success'); toast('Сохранено')
      },
    },
  })
}

export function guestConsentText(op, shop) {
  return `Я даю согласие ${op || '[укажите: ИП ФИО или организация, ИНН, адрес]'} (кофейня «${shop}») на обработку моих персональных данных: имени, которое я указал(а), истории заказов и покупок, технических данных для отправки уведомлений.

Цель: принять и выполнить мой заказ, сообщить о его статусе, вести мою карту гостя.

Действия с данными: сбор, запись, хранение, уточнение, использование, удаление — с помощью средств автоматизации. Данные не передаются третьим лицам и не используются для рекламы и рассылок.

Согласие действует до его отзыва. Отозвать согласие и удалить свои данные можно в любой момент кнопкой «Удалить мои данные» в профиле.`
}
export function guestConsentSheet(S) {
  const c = Object.assign({}, S.settings.guestConsent)
  const before = JSON.stringify([c.on, c.operator, c.text])
  sheet({
    title: 'Согласие гостей',
    tall: true,
    head: () => h`<button class="btn sm" data-a="save">Сохранить</button>`,
    render: () => h`<p class="hint">О гостях хранится только имя (может быть любым, хоть «Капучино-мэн»), история заказов и данные для уведомлений — без телефона и почты. Гость отмечает согласие отдельной галочкой перед первым заказом, а удалить свои данные может сам в профиле. Это не юридическая консультация — текст лучше показать юристу.</p>
      <label class="row switch-row card-row"><span class="main"><span class="t">Спрашивать согласие</span><span class="s">Отдельная галочка, без неё заказ не оформить</span></span><input type="checkbox" class="switch" data-i="on" ${c.on !== false ? 'checked' : ''}></label>
      <div class="field"><label>От чьего имени (оператор данных)</label><input value="${c.operator || ''}" data-i="op" maxlength="200" placeholder="ИП Иванов Иван Иванович, ИНН 000000000000, г. Нальчик"><small>Будет подставлено в текст согласия</small></div>
      <div class="field"><label>Текст согласия</label><textarea rows="10" data-i="text">${c.text || guestConsentText(c.operator, S.settings.name)}</textarea></div>
      <button class="btn ghost full" data-a="reset">Вернуть стандартный текст</button>`,
    actions: {
      on: (el) => { c.on = el.checked },
      op: (el, sh) => { const auto = !c.text || c.text === guestConsentText(c.operator, S.settings.name); c.operator = el.value; if (auto) { c.text = ''; const ta = sh.find('textarea'); if (ta) ta.value = guestConsentText(c.operator, S.settings.name) } },
      text: (el) => { c.text = el.value },
      reset: (el, sh) => { c.text = ''; sh.update() },
      save: async (el, sh) => {
        c.operator = String(c.operator || '').trim()
        const std = guestConsentText(c.operator, S.settings.name)
        if (!c.text || c.text.trim() === std.trim()) c.text = ''
        if (JSON.stringify([c.on, c.operator, c.text]) !== before) c.ver = String(Date.now())
        await saveSettings(S, { guestConsent: { on: c.on !== false, operator: c.operator, text: c.text || '', ver: c.ver || '1' } })
        sh.close(); haptic('success'); toast(c.operator ? 'Сохранено' : 'Сохранено. Не забудьте указать, от чьего имени согласие', { ms: 4000 })
      },
    },
  })
}

/* ======================= Уведомления на этом устройстве ======================= */
const prefKey = (S) => 'astord.push.' + S.acc.key
export function devicePrefs(S) {
  try { return Object.assign({ orders: true, cancel: true, sound: true, repeat: true }, JSON.parse(localStorage.getItem(prefKey(S)) || '{}')) } catch (_) { return { orders: true, cancel: true, sound: true, repeat: true } }
}
function saveDevicePrefs(S, p) { try { localStorage.setItem(prefKey(S), JSON.stringify(p)) } catch (_) {} }
function notifyLabel(S) {
  const p = devicePrefs(S)
  return (p.push ? 'Push включены' : 'Push выключены') + ' · звук ' + (p.sound ? 'вкл.' : 'выкл.')
}
export function pushApi(S, pref) {
  return { key: () => S.backend.pushKey(), save: (sub) => S.backend.pushSave(sub, pref), drop: (ep) => S.backend.pushDrop(ep) }
}
export function notifySheet(S) {
  const p = devicePrefs(S)
  const st = { sub: null, busy: false, last: '' }
  currentSub().then((x) => { st.sub = x; if (!x && p.push) { p.push = false; saveDevicePrefs(S, p) } sh.update() })
  const prefList = () => ['orders', 'cancel'].filter((k) => p[k])
  const sh = sheet({
    title: 'Уведомления и звук',
    tall: true,
    render: () => {
      const ps = pushStatus()
      const on = !!st.sub && p.push
      return h`
        <div class="card notify-card ${on ? 'on' : ''}">${icon(on ? 'bell' : 'belloff')}<div class="grow"><b>${on ? 'Push-уведомления включены' : 'Push-уведомления выключены'}</b>
          <div class="sub">${on ? 'Заказы придут, даже если приложение закрыто или телефон заблокирован.' : 'Без них вы узнаете о заказе, только когда приложение открыто.'}</div></div></div>
        ${!ps.ok ? h`<div class="banner warn">${icon('info')}<span>${pushWhyText(ps.why)}</span></div>` : ''}
        ${ps.ok ? (on ? h`<div class="btns"><button class="btn sec" data-a="test" data-once>Проверить</button><button class="btn sec danger-t" data-a="off" data-once>Выключить</button></div>`
          : h`<button class="btn big full" data-a="on" data-once>${icon('bell')} Включить уведомления</button>`) : ''}
        ${st.last ? h`<p class="hint">${st.last}</p>` : ''}
        <div class="list-title">О чём сообщать</div>
        <div class="list">
          <label class="row switch-row"><span class="main"><span class="t">Новые заказы</span><span class="s">И напоминание, если заказ долго не приняли</span></span><input type="checkbox" class="switch" data-i="pref" data-k="orders" ${p.orders ? 'checked' : ''}></label>
          <label class="row switch-row"><span class="main"><span class="t">Гость отменил заказ</span></span><input type="checkbox" class="switch" data-i="pref" data-k="cancel" ${p.cancel ? 'checked' : ''}></label>
        </div>
        <div class="list-title">Когда приложение открыто</div>
        <div class="list">
          <label class="row switch-row"><span class="main"><span class="t">Звук нового заказа</span></span><input type="checkbox" class="switch" data-i="pref" data-k="sound" ${p.sound ? 'checked' : ''}></label>
          <label class="row switch-row"><span class="main"><span class="t">Повторять, пока заказ не принят</span><span class="s">Каждые 20 секунд</span></span><input type="checkbox" class="switch" data-i="pref" data-k="repeat" ${p.repeat ? 'checked' : ''}></label>
          <button class="row nav" data-a="hear">${icon('bell')}<span class="main"><span class="t">Послушать сигнал</span></span></button>
        </div>
        <p class="hint">Уведомления включаются отдельно на каждом телефоне или планшете. На iPhone — только в приложении, установленном на экран «Домой» (iOS 16.4 и новее).</p>`
    },
    actions: {
      on: async () => {
        try {
          st.sub = await enablePush(pushApi(S, prefList()))
          p.push = true; saveDevicePrefs(S, p); haptic('success'); st.last = 'Готово. Нажмите «Проверить» — должно прийти тестовое уведомление.'
        } catch (e) { st.last = pushWhyText(e.why || (e && e.status ? '' : 'unsupported')); if (e && e.status) st.last = humanError(e) }
        sh.update()
      },
      off: async () => { await disablePush(pushApi(S, [])); st.sub = null; p.push = false; saveDevicePrefs(S, p); st.last = ''; sh.update(); toast('Уведомления выключены') },
      test: async () => {
        try {
          const r = await S.backend.pushTest(st.sub ? st.sub.endpoint : '')
          st.last = r.sent ? 'Отправлено — уведомление придёт через пару секунд. Если не пришло, проверьте, что для приложения разрешены уведомления в настройках телефона.' : 'Сервер не смог доставить уведомление (' + ((r.results[0] || {}).status || 'нет подписки') + '). Выключите и включите снова.'
        } catch (e) { st.last = humanError(e) }
        sh.update()
      },
      pref: async (el) => {
        p[el.dataset.k] = el.checked; saveDevicePrefs(S, p); haptic()
        if ((el.dataset.k === 'orders' || el.dataset.k === 'cancel') && st.sub) { try { await S.backend.pushSave(st.sub.toJSON(), prefList()) } catch (_) {} }
        window.App.refresh()
      },
      hear: () => chime('order'),
    },
  })
}

function consentSheet(S) {
  const c = Object.assign({ on: false, text: '' }, S.settings.consent || {})
  sheet({
    title: 'Согласие на обработку данных',
    head: () => h`<button class="btn sm" data-a="save">Сохранить</button>`,
    render: () => h`<p class="hint">Приложение хранит о сотрудниках только имя (можно прозвище) и логин — без телефона, почты и документов. Поэтому отдельное согласие обычно не требуется. Если хотите — включите: новые сотрудники увидят текст и отметят согласие при входе по приглашению. (Это не юридическая консультация.)</p>
      <label class="row switch-row card-row"><span class="main"><span class="t">Спрашивать согласие</span></span><input type="checkbox" class="switch" data-i="on" ${c.on ? 'checked' : ''}></label>
      <div class="field"><label>Текст</label><textarea rows="6" data-i="text">${c.text || DEFAULT_CONSENT}</textarea></div>`,
    actions: {
      on: (el) => { c.on = el.checked },
      text: (el) => { c.text = el.value },
      save: async (el, sh) => { if (!c.text) c.text = DEFAULT_CONSENT; await saveSettings(S, { consent: c }); sh.close(); toast('Сохранено') },
    },
  })
}
export { alertDlg }
