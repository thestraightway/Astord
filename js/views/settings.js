// Настройки: профиль, внешний вид, нижнее меню, блокировка, функции кофейни, данные, облако.
import { h } from '../ui/dom.js'
import { icon } from '../ui/icons.js'
import { sheet, toast, haptic, confirmDlg, promptDlg, alertDlg } from '../ui/ui.js'
import { colorFor, initials, COLORS, download, num, today } from '../core/util.js'
import { SECTIONS, MODULES, PAY_TYPES, payTitle, DEFAULT_SETTINGS } from '../core/perms.js'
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
        <button class="row nav" data-a="pin"><span class="row-ic">${icon('lock')}</span><span class="main"><span class="t">PIN-код</span><span class="s">${acc.pin ? 'Включён · блокировка через ' + lockLabel(acc.lockAfter) : 'Выключен — удобно, если телефон общий'}</span></span>${icon('right', 'chev')}</button>
        <button class="row nav" data-a="accounts"><span class="row-ic">${icon('users')}</span><span class="main"><span class="t">Аккаунты на устройстве</span><span class="s">${Accounts.list().length} · можно быстро переключаться</span></span>${icon('right', 'chev')}</button>
      </div>

      ${S.isOwner ? h`<div class="list-title">Кофейня</div>
      <div class="list">
        <button class="row nav" data-a="shop"><span class="row-ic">${icon('cup')}</span><span class="main"><span class="t">${set.name}</span><span class="s">Название, сиропы, склад</span></span>${icon('right', 'chev')}</button>
        <button class="row nav" data-a="modules"><span class="row-ic">${icon('spark')}</span><span class="main"><span class="t">Функции</span><span class="s">Включено ${MODULES.filter((m) => S.mod(m.k)).length} из ${MODULES.length}</span></span>${icon('right', 'chev')}</button>
        ${!S.solo ? h`<button class="row nav" data-a="consent"><span class="row-ic">${icon('shield')}</span><span class="main"><span class="t">Согласие на обработку данных</span><span class="s">${set.consent && set.consent.on ? 'Показывается новым сотрудникам' : 'Выключено'}</span></span>${icon('right', 'chev')}</button>` : ''}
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
      <div class="field"><label>Предупреждать, если запаса меньше чем на, дней</label><input value="${st.lowDays}" inputmode="numeric" data-i="f" data-k="lowDays"></div>`,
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

function modulesSheet(S) {
  const mods = Object.assign({}, S.settings.modules)
  sheet({
    title: 'Функции',
    head: () => h`<button class="btn sm" data-a="save">Сохранить</button>`,
    render: () => h`<p class="hint">Выключите то, чем не пользуетесь — приложение станет проще для всей команды. Данные при этом не удаляются.</p>
      <div class="list">${MODULES.map((m) => h`<label class="row switch-row"><span class="main"><span class="t">${m.t}</span><span class="s">${m.d}</span></span><input type="checkbox" class="switch" data-i="m" data-k="${m.k}" ${mods[m.k] !== false ? 'checked' : ''}></label>`)}</div>`,
    actions: {
      m: (el) => { mods[el.dataset.k] = el.checked },
      save: async (el, sh) => { await saveSettings(S, { modules: mods }); sh.close(); haptic('success'); toast('Сохранено для всей команды') },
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
