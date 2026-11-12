// Стартовые экраны: приветствие, режим «один», создание облака, приглашение, вход, PIN, загрузка.
import { h, scope, $ } from '../ui/dom.js'
import { icon } from '../ui/icons.js'
import { toast, haptic, confirmDlg, alertDlg } from '../ui/ui.js'
import { Accounts, LastServer } from '../core/accounts.js'
import { cloudInfo, cloudSetup, cloudJoin, cloudLogin, uploadAll, normServer, humanError } from '../core/cloud.js'
import { seedData } from '../core/seed.js'
import { hasLegacy, legacyRecords, legacySummary } from '../core/legacy.js'
import { DEFAULT_SETTINGS, MODULES, MODULE_GROUPS, START_MODULES } from '../core/perms.js'
import { translit, colorFor, initials, uid, isIOS, isStandalone } from '../core/util.js'
import { Store } from '../core/store.js'

const CFG = window.ASTORD_CONFIG || {}
const defaultServer = () => normServer(CFG.server || LastServer.get() || '')

let st = { screen: '', data: {} }
const el = () => $('#screen')

export const Start = {
  show(screen, data = {}) {
    st = { screen, data: Object.assign({}, data), busy: false }
    document.body.classList.remove('in-app')
    el().classList.add('on')
    render()
    if (screen === 'lock') st.pin = ''
  },
  hide() { el().classList.remove('on'); el().innerHTML = '' },
  progress(text) {
    const box = document.createElement('div')
    box.className = 'progress-screen'
    box.innerHTML = String(h`<div class="logo-mark">${icon('cup')}</div><div class="pr-text">${text}</div><div class="pr-bar"><span></span></div>`)
    document.body.appendChild(box)
    const bar = box.querySelector('.pr-bar span')
    return {
      set(f) { bar.style.width = Math.round(Math.max(0.04, Math.min(1, f)) * 100) + '%' },
      text(t) { box.querySelector('.pr-text').textContent = t },
      done() { box.classList.add('out'); setTimeout(() => box.remove(), 250) },
    }
  },
}

function render() {
  const fn = SCREENS[st.screen] || SCREENS.welcome
  el().innerHTML = String(h`<div class="start" data-scope="start"><div class="start-in">${fn()}</div></div>`)
  const f = el().querySelector('[autofocus]')
  if (f && !('ontouchstart' in window)) f.focus()
}
const go = (screen, data) => { Object.assign(st.data, data || {}); st.screen = screen; st.busy = false; render(); el().scrollTop = 0 }
const v = (name) => { const x = el().querySelector(`[name="${name}"]`); return x ? (x.type === 'checkbox' ? x.checked : x.value.trim()) : '' }
const back = (to = 'welcome') => h`<button class="start-back" data-a="go" data-to="${to}">${icon('left')} Назад</button>`
function busy(on) { st.busy = on; for (const b of el().querySelectorAll('.btn')) b.disabled = on; const s = el().querySelector('.spin-place'); if (s) s.innerHTML = on ? '<span class="spin"></span>' : '' }
function err(msg) { const e = el().querySelector('.form-err'); if (e) { e.textContent = msg; e.hidden = !msg } if (msg) haptic('error') }

/* ======================= Экраны ======================= */
const SCREENS = {
  welcome() {
    const accs = Accounts.list()
    return h`
      <div class="hero"><div class="logo-mark">${icon('cup')}</div><h1>ASTORD</h1><p>Касса, склад и учёт для кофейни</p></div>
      <div class="choice">
        <button class="choice-btn" data-a="go" data-to="solo">${icon('phone')}<span><b>Начать одному</b><small>Всё на этом телефоне, работает без интернета. Облако можно подключить потом.</small></span></button>
        <button class="choice-btn" data-a="go" data-to="join">${icon('key')}<span><b>У меня есть приглашение</b><small>Код или ссылка от владельца кофейни</small></span></button>
        <button class="choice-btn" data-a="go" data-to="login">${icon('user')}<span><b>Войти</b><small>Уже есть логин в облаке кофейни</small></span></button>
        <button class="choice-btn" data-a="go" data-to="cloud">${icon('cloud')}<span><b>Создать облако кофейни</b><small>Для владельца: общий учёт для всей команды, роли и права</small></span></button>
      </div>
      ${st.data.adding && accs.length ? h`<button class="btn ghost full" data-a="cancelAdd">Отмена</button>` : ''}
      ${installHint()}`
  },

  solo() {
    const legacy = hasLegacy() ? legacySummary() : null
    const exists = Accounts.get('solo')
    return h`${back()}
      <h2>Работать одному</h2>
      <p class="lead">Данные хранятся только на этом устройстве. Интернет не нужен. Позже можно перенести всё в облако и пригласить команду.</p>
      ${exists ? h`<div class="banner info">На этом устройстве уже есть данные без облака. <button class="link" data-a="openSolo">Открыть их</button></div>` : ''}
      <div class="field"><label>Название кофейни</label><input name="shop" value="ASTORD" maxlength="40"></div>
      <div class="field"><label>Как вас зовут</label><input name="name" placeholder="Имя" maxlength="40" autofocus></div>
      ${legacy ? h`<label class="check-row"><input type="checkbox" name="legacy" checked><span><b>Перенести данные из прошлой версии</b><small>Найдено: ${legacy.products} напитков, ${legacy.sales} чеков, остатки склада</small></span></label>` : ''}
      <label class="check-row"><input type="checkbox" name="seed" checked ${legacy ? 'disabled' : ''}><span><b>Загрузить меню ASTORD</b><small>45 напитков и 12 заготовок с тех. картами и себестоимостью</small></span></label>
      ${featuresBlock(true)}
      <div class="form-err" hidden></div>
      <button class="btn big full" data-a="createSolo">Начать <span class="spin-place"></span></button>`
  },

  cloud() {
    return h`${back()}
      <h2>Облако кофейни</h2>
      <p class="lead">Нужен свой сервер PocketBase — как его поднять, написано в инструкции (10–15 минут). Сюда введите его адрес и данные администратора сервера.</p>
      <div class="field"><label>Адрес облака</label><input name="server" value="${st.data.server || defaultServer()}" placeholder="https://astord.example.ru" inputmode="url" autocapitalize="off" autocorrect="off"></div>
      <div class="form-err" hidden></div>
      <button class="btn big full" data-a="checkCloud">Проверить <span class="spin-place"></span></button>`
  },

  cloud2() {
    const solo = Accounts.get('solo')
    const legacy = hasLegacy()
    return h`${back('cloud')}
      <h2>Создание облака</h2>
      <p class="lead">Сервер: <b>${st.data.server}</b></p>
      <div class="list-title">Администратор сервера</div>
      <div class="field"><label>Email администратора</label><input name="suEmail" type="email" autocapitalize="off" value="${st.data.suEmail || ''}"></div>
      <div class="field"><label>Пароль администратора</label><input name="suPass" type="password" autocomplete="off"></div>
      <div class="list-title">Владелец — это вы</div>
      <div class="field"><label>Ваше имя</label><input name="name" maxlength="40" value="${st.data.name || ''}" data-i="nameToLogin"></div>
      <div class="field"><label>Логин (латиницей)</label><input name="username" value="${st.data.username || ''}" autocapitalize="off" autocorrect="off" maxlength="32"></div>
      <div class="field"><label>Главный пароль (минимум 8 символов)</label><input name="pass" type="password" autocomplete="new-password"></div>
      <div class="field"><label>Повторите пароль</label><input name="pass2" type="password" autocomplete="new-password"></div>
      <div class="field"><label>Название кофейни</label><input name="shop" value="${st.data.shop || 'ASTORD'}" maxlength="40"></div>
      ${solo ? h`<label class="check-row"><input type="checkbox" name="moveSolo" checked><span><b>Перенести данные с этого устройства</b><small>Меню, склад, чеки, расходы из режима «один»</small></span></label>`
        : legacy ? h`<label class="check-row"><input type="checkbox" name="legacy" checked><span><b>Перенести данные из прошлой версии</b><small>Меню, остатки, чеки</small></span></label>`
          : h`<label class="check-row"><input type="checkbox" name="seed" checked><span><b>Загрузить меню ASTORD</b><small>45 напитков и 12 заготовок с тех. картами и себестоимостью</small></span></label>`}
      ${featuresBlock(false)}
      <p class="hint">Главный пароль знаете только вы. С ним вы приглашаете и отключаете сотрудников, раздаёте права и видите журнал действий.</p>
      <div class="form-err" hidden></div>
      <button class="btn big full" data-a="createCloud">Создать облако <span class="spin-place"></span></button>`
  },

  join() {
    const d = st.data
    if (!d.info) {
      return h`${back()}
        <h2>Вход по приглашению</h2>
        <p class="lead">Код приглашения выдаёт владелец. Если открыли ссылку — всё уже заполнено.</p>
        <div class="field"><label>Адрес облака</label><input name="server" value="${d.server || defaultServer()}" placeholder="https://…" inputmode="url" autocapitalize="off" autocorrect="off"></div>
        <div class="field"><label>Код приглашения</label><input name="code" value="${d.code || ''}" placeholder="XXXX-XXXX" autocapitalize="characters" autocorrect="off" class="code-input"></div>
        <div class="form-err" hidden></div>
        <button class="btn big full" data-a="joinCheck">Дальше <span class="spin-place"></span></button>`
    }
    const consent = d.info.consent || {}
    return h`${back('join')}
      <div class="join-shop"><div class="logo-mark sm">${icon('cup')}</div><div><b>${d.info.name || 'Кофейня'}</b><div class="sub">Приглашение ${fmtCode(d.code)}</div></div></div>
      <div class="field"><label>Как вас зовут</label><input name="name" maxlength="40" value="${d.name || ''}" data-i="nameToLogin" autofocus></div>
      <div class="field"><label>Логин для входа (латиницей)</label><input name="username" value="${d.username || ''}" autocapitalize="off" autocorrect="off" maxlength="32"><small>Понадобится, чтобы войти на другом телефоне</small></div>
      <div class="field"><label>Придумайте пароль (минимум 6 символов)</label><input name="pass" type="password" autocomplete="new-password"></div>
      ${consent.on ? h`<div class="consent"><div class="consent-text">${consent.text || 'Согласие на обработку персональных данных'}</div>
        <label class="check-row"><input type="checkbox" name="consent"><span><b>Я согласен(а)</b></span></label></div>` : ''}
      <div class="form-err" hidden></div>
      <button class="btn big full" data-a="joinGo">Присоединиться <span class="spin-place"></span></button>`
  },

  login() {
    return h`${back()}
      <h2>Вход</h2>
      <div class="field"><label>Адрес облака</label><input name="server" value="${st.data.server || defaultServer()}" placeholder="https://…" inputmode="url" autocapitalize="off" autocorrect="off"></div>
      <div class="field"><label>Логин</label><input name="username" value="${st.data.username || ''}" autocapitalize="off" autocorrect="off" autocomplete="username"></div>
      <div class="field"><label>Пароль</label><input name="pass" type="password" autocomplete="current-password" data-enter="login"></div>
      <p class="hint">Забыли пароль? Владелец может задать новый в разделе «Команда».</p>
      <div class="form-err" hidden></div>
      <button class="btn big full" data-a="login">Войти <span class="spin-place"></span></button>`
  },

  lock() {
    const acc = st.data.acc || Accounts.active()
    if (!acc) return SCREENS.welcome()
    const others = Accounts.list().filter((a) => a.key !== acc.key)
    const pin = st.pin || ''
    return h`<div class="lock">
      <div class="ava xl" style="background:${acc.color || colorFor(acc.name)}">${initials(acc.name)}</div>
      <div class="lock-name">${acc.name}</div>
      <div class="sub">${acc.mode === 'solo' ? 'Без облака' : acc.shop || ''}</div>
      <div class="pin-dots ${st.pinErr ? 'shake' : ''}">${[0, 1, 2, 3].map((i) => h`<i class="${i < pin.length ? 'on' : ''}"></i>`)}</div>
      <div class="keypad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => h`<button data-a="pin" data-n="${n}">${n}</button>`)}<span></span><button data-a="pin" data-n="0">0</button><button data-a="pinDel" aria-label="Стереть">${icon('left')}</button></div>
      ${others.length ? h`<div class="lock-others">${others.map((a) => h`<button class="lock-acc" data-a="pickAcc" data-key="${a.key}"><span class="ava sm" style="background:${a.color || colorFor(a.name)}">${initials(a.name)}</span>${a.name}</button>`)}</div>` : ''}
      <button class="btn ghost" data-a="forgotPin">Забыли PIN?</button>
    </div>`
  },

  error() {
    return h`<div class="hero"><div class="logo-mark warn">${icon('warn')}</div><h2>Не получилось открыть</h2><p>${st.data.msg}</p></div>
      <button class="btn big full" data-a="retry">Повторить</button>
      <button class="btn ghost full" data-a="go" data-to="welcome">Другой аккаунт</button>`
  },
}
// Какие функции включить с самого начала (поменять можно в любой момент: Настройки → Функции)
function featuresBlock(solo) {
  const list = MODULES.filter((m) => !(m.cloud && solo))
  const on = list.filter((m) => START_MODULES[m.k]).map((m) => m.t.toLowerCase())
  const off = list.filter((m) => !START_MODULES[m.k]).map((m) => m.t.toLowerCase())
  return h`<details class="feat"><summary><span class="grow"><b>Функции</b><small>Включено: ${on.join(', ')}. Выключено: ${off.join(', ')}.</small></span><span class="link">Изменить</span></summary>
    ${MODULE_GROUPS.map((g) => { const ms = list.filter((m) => m.g === g); return ms.length ? h`<div class="list-title">${g}</div><div class="list">${ms.map((m) => h`<label class="row switch-row"><span class="main"><span class="t">${m.t}</span><span class="s">${m.d}</span></span><input type="checkbox" class="switch" name="mod_${m.k}" ${START_MODULES[m.k] ? 'checked' : ''}></label>`)}</div>` : '' })}
    <p class="hint">Склад выключен, пока вы только начинаете: касса, отчёты и себестоимость работают и без него. Включите, когда будете готовы вести остатки.</p>
  </details>`
}
const chosenModules = () => { const out = {}; for (const m of MODULES) { const x = el().querySelector(`[name="mod_${m.k}"]`); out[m.k] = x ? x.checked : !!START_MODULES[m.k] } return out }

function installHint() {
  if (isStandalone()) return ''
  if (isIOS()) return h`<div class="install-hint">${icon('share')}<span><b>Установите на экран «Домой»</b>Нажмите «Поделиться» в Safari → «На экран „Домой“». Так приложение открывается мгновенно и работает без интернета.</span></div>`
  if (window.__installPrompt) return h`<button class="install-hint tap" data-a="install">${icon('download')}<span><b>Установить приложение</b>Иконка на главном экране, работает без интернета</span></button>`
  return ''
}
// после входа в браузере на iPhone: напомнить установить и войти уже в приложении
async function afterBrowserJoin(username) {
  if (!isIOS() || isStandalone()) return
  const { alertDlg } = await import('../ui/ui.js')
  await alertDlg('Установите приложение', `Нажмите «Поделиться» → «На экран „Домой“». Затем откройте ASTORD с экрана «Домой» и войдите: логин «${username}» и ваш пароль. В Safari и в приложении данные хранятся отдельно.`)
}
const fmtCode = (c) => { c = String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); return c.length === 8 ? c.slice(0, 4) + '-' + c.slice(4) : c }

/* ======================= Действия ======================= */
scope('start', {
  go: (b) => go(b.dataset.to, b.dataset.to === 'join' ? { info: null } : {}),
  cancelAdd: () => { const a = Accounts.active() || Accounts.list()[0]; if (a) window.App.open(a) },
  nameToLogin: (inp) => {
    const u = el().querySelector('[name=username]')
    if (u && (!u.value || u.dataset.auto)) { u.value = translit(inp.value); u.dataset.auto = '1' }
  },
  openSolo: () => window.App.open(Accounts.get('solo')),
  install: async () => { const p = window.__installPrompt; if (!p) return; p.prompt(); try { await p.userChoice } catch (_) {} window.__installPrompt = null; render() },

  async createSolo() {
    if (st.busy) return
    const name = v('name'), shop = v('shop') || 'Кофейня'
    if (!name) return err('Как вас зовут?')
    busy(true)
    try {
      if (Accounts.get('solo')) {
        const ok = await confirmDlg('Начать заново?', 'Данные, которые уже есть на устройстве в режиме «один», будут удалены.', 'Удалить и начать', true)
        if (!ok) { busy(false); return }
        await new Store('solo').destroy()
        Accounts.remove('solo')
      }
      const mods = chosenModules()
      const acc = Accounts.add({ key: 'solo', mode: 'solo', name, color: colorFor(name), shop, prefs: {} })
      const useLegacy = v('legacy'), useSeed = v('seed')
      await window.App.open(acc, {
        afterOpen: async (S) => {
          let data = null
          if (useLegacy) data = legacyRecords('solo')
          else if (useSeed) data = seedData('solo')
          await S.store.put('settings', { id: 'shopsettings000', data: Object.assign({}, DEFAULT_SETTINGS, { name: (data && data.name) || shop, modules: mods }) })
          if (data) {
            for (const c of ['ingredients', 'products', 'costs', 'tasks', 'sales', 'moves', 'expenses']) if (data[c] && data[c].length) await S.store.put(c, data[c])
            await S.backend.rebuildAll()
          }
        },
      })
      toast('Готово! Можно работать.')
    } catch (e) { busy(false); err(humanError(e)) }
  },

  async checkCloud() {
    if (st.busy) return
    const server = normServer(v('server'))
    if (!server) return err('Введите адрес облака')
    busy(true)
    try {
      const info = await cloudInfo(server)
      if (info.app !== 'astord') throw new Error('По этому адресу не облако ASTORD. Проверьте, что папки pb_hooks и pb_migrations загружены на сервер.')
      LastServer.set(server)
      if (info.ready) { await alertDlg('Облако уже настроено', 'Владелец уже создан. Войдите под его логином.'); return go('login', { server }) }
      go('cloud2', { server })
    } catch (e) { busy(false); err(e.message && !e.status ? (/[а-я]/i.test(e.message) ? e.message : humanError(e)) : humanError(e)) }
  },

  async createCloud() {
    if (st.busy) return
    const d = st.data
    const f = { suEmail: v('suEmail'), suPass: v('suPass'), name: v('name'), username: v('username').toLowerCase(), pass: v('pass'), pass2: v('pass2'), shop: v('shop') || 'Кофейня' }
    Object.assign(d, { suEmail: f.suEmail, name: f.name, username: f.username, shop: f.shop })
    if (!f.suEmail || !f.suPass) return err('Введите данные администратора сервера')
    if (!f.name) return err('Укажите ваше имя')
    if (!/^[a-z0-9_.-]{3,32}$/.test(f.username)) return err('Логин: от 3 символов, латинские буквы и цифры')
    if (f.pass.length < 8) return err('Главный пароль — минимум 8 символов')
    if (f.pass !== f.pass2) return err('Пароли не совпадают')
    const moveSolo = v('moveSolo'), useLegacy = v('legacy'), useSeed = v('seed')
    const mods = chosenModules()
    busy(true)
    let pr = null
    try {
      const color = colorFor(f.name)
      const res = await cloudSetup(d.server, { email: f.suEmail, password: f.suPass }, {
        username: f.username, name: f.name, password: f.pass, color,
        settings: Object.assign({}, DEFAULT_SETTINGS, { name: f.shop, modules: mods, orders: Object.assign({}, DEFAULT_SETTINGS.orders, { tzo: -new Date().getTimezoneOffset() }) }),
      })
      const owner = res.record
      // данные для загрузки
      let data = null
      if (moveSolo) data = await soloRecords(owner.id)
      else if (useLegacy) data = legacyRecords(owner.id)
      else if (useSeed) data = seedData(owner.id)
      if (data) {
        pr = Start.progress('Загружаем данные в облако…')
        await uploadAll(d.server, res.token, data, (i, n) => pr.set(n ? i / n : 1))
        pr.done(); pr = null
      }
      const acc = Accounts.add({ key: Accounts.cloudKey(d.server, owner.id), mode: 'cloud', server: d.server, uid: owner.id, username: owner.username, name: owner.name, color, shop: f.shop, token: res.token, record: owner })
      LastServer.set(d.server)
      await window.App.open(acc)
      if (moveSolo) {
        const ok = await confirmDlg('Данные перенесены в облако', 'Удалить копию «без облака» с этого устройства? Она больше не нужна.', 'Удалить', true)
        if (ok) { await new Store('solo').destroy(); Accounts.remove('solo') }
      }
      toast('Облако создано. Пригласите команду в разделе «Команда».', { ms: 4000 })
      afterBrowserJoin(owner.username)
    } catch (e) { if (pr) pr.done(); busy(false); err(humanError(e)) }
  },

  async joinCheck() {
    if (st.busy) return
    const server = normServer(v('server')), code = v('code').toUpperCase().replace(/[^A-Z0-9]/g, '')
    if (!server) return err('Введите адрес облака')
    if (code.length < 6) return err('Введите код приглашения')
    busy(true)
    try {
      const info = await cloudInfo(server)
      if (info.app !== 'astord' || !info.ready) throw new Error('По этому адресу нет облака кофейни')
      LastServer.set(server)
      go('join', { server, code, info })
    } catch (e) { busy(false); err(e.status ? humanError(e) : (/[а-я]/i.test(e.message || '') ? e.message : humanError(e))) }
  },

  async joinGo() {
    if (st.busy) return
    const d = st.data
    const name = v('name'), username = v('username').toLowerCase(), pass = v('pass')
    Object.assign(d, { name, username })
    if (!name) return err('Как вас зовут?')
    if (!/^[a-z0-9_.-]{3,32}$/.test(username)) return err('Логин: от 3 символов, латинские буквы и цифры')
    if (pass.length < 6) return err('Пароль — минимум 6 символов')
    if (d.info.consent && d.info.consent.on && !v('consent')) return err('Нужно согласие')
    busy(true)
    try {
      const color = colorFor(name)
      const res = await cloudJoin(d.server, { code: d.code, name, username, password: pass, color, consent: !!v('consent') })
      const u = res.record
      const acc = Accounts.add({ key: Accounts.cloudKey(d.server, u.id), mode: 'cloud', server: d.server, uid: u.id, username: u.username, name: u.name, color, shop: d.info.name, token: res.token, record: u })
      await window.App.open(acc)
      toast('Добро пожаловать в команду!')
      afterBrowserJoin(u.username)
    } catch (e) { busy(false); err(humanError(e)) }
  },

  async login() {
    if (st.busy) return
    const server = normServer(v('server')), username = v('username').toLowerCase(), pass = v('pass')
    Object.assign(st.data, { server, username })
    if (!server || !username || !pass) return err('Заполните все поля')
    busy(true)
    try {
      const info = await cloudInfo(server).catch((e) => { throw e })
      const res = await cloudLogin(server, username, pass)
      const u = res.record
      LastServer.set(server)
      const key = Accounts.cloudKey(server, u.id)
      const prev = Accounts.get(key) || {}
      const acc = Accounts.add(Object.assign({}, prev, { key, mode: 'cloud', server, uid: u.id, username: u.username, name: u.name, color: u.color || colorFor(u.name), shop: info.name, token: res.token, record: u }))
      await window.App.open(acc)
    } catch (e) { busy(false); err(humanError(e)) }
  },

  async pin(b) {
    const acc = st.data.acc
    if ((st.pin || '').length >= 4) return
    st.pin = (st.pin || '') + b.dataset.n
    st.pinErr = false
    haptic()
    render()
    if (st.pin.length === 4) {
      const ok = await Accounts.checkPin(acc, st.pin)
      if (ok) {
        if (st.data.keepSession && window.App.S && window.App.S.acc.key === acc.key) { Start.hide(); document.body.classList.add('in-app') }
        else window.App.open(acc)
      } else { st.pin = ''; st.pinErr = true; render(); haptic('error') }
    }
  },
  pinDel: () => { st.pin = (st.pin || '').slice(0, -1); render() },
  pickAcc: (b) => {
    const a = Accounts.get(b.dataset.key)
    if (!a) return
    if (window.App.S) window.App.close()
    if (a.pin) Start.show('lock', { acc: a }); else window.App.open(a)
  },
  async forgotPin() {
    const acc = st.data.acc
    if (acc.mode === 'solo') {
      const ok = await confirmDlg('Сбросить PIN?', 'PIN на этом устройстве будет снят. Данные останутся.', 'Сбросить', true)
      if (!ok) return
      await Accounts.setPin(acc.key, null)
      return window.App.open(Accounts.get(acc.key))
    }
    const { promptDlg } = await import('../ui/ui.js')
    const pass = await promptDlg('Вход по паролю', 'Введите пароль аккаунта ' + (acc.username || ''), { type: 'password' }, 'Войти')
    if (!pass) return
    try {
      const res = await cloudLogin(acc.server, acc.username, pass)
      Accounts.update(acc.key, { token: res.token, record: res.record, pin: null })
      window.App.open(Accounts.get(acc.key))
      toast('PIN снят. Задать новый можно в настройках.')
    } catch (e) { toast(humanError(e), { kind: 'err' }) }
  },
  retry: () => { const a = st.data.acc || Accounts.active(); if (a) window.App.open(a); else go('welcome') },
})

// Все записи режима «один» для переноса в облако (с заменой автора на владельца)
async function soloRecords(ownerId) {
  const store = await new Store('solo').open()
  const out = {}
  const fix = (r) => { const o = Object.assign({}, r); for (const k of ['by', 'cby', 'doneby', 'eby']) if (o[k] === 'solo') o[k] = ownerId; if (o.who === 'solo') o.who = ownerId; return o }
  for (const c of ['ingredients', 'products', 'costs', 'tasks', 'expenses', 'shifts', 'moves', 'sales']) out[c] = (await store.allFromDB(c)).map(fix)
  store.close()
  return out
}

export { uid }
