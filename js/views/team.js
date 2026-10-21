// Команда (только владелец): сотрудники, приглашения с QR, роли и права, отключение, журнал действий.
import { h, raw } from '../ui/dom.js'
import { icon } from '../ui/icons.js'
import { sheet, toast, haptic, confirmDlg, promptDlg } from '../ui/ui.js'
import { rub, fdt, ago, inviteCode, initials, colorFor, shareText, plural, fqty, fdate } from '../core/util.js'
import { PERMS, PRESETS, presetTitle, permStr, permList } from '../core/perms.js'
import { humanError } from '../core/cloud.js'
import { ingName } from '../core/model.js'

const fmtCode = (c) => c.slice(0, 4) + '-' + c.slice(4)
const appUrl = () => location.origin + location.pathname
const inviteLink = (S, code) => appUrl() + '#join=' + encodeURIComponent(S.acc.server + '~' + code)

let qrLoading = null
function loadQR() {
  if (window.qrcode) return Promise.resolve()
  if (!qrLoading) qrLoading = new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'vendor/qrcode.js'; s.onload = res; s.onerror = rej; document.head.appendChild(s) })
  return qrLoading
}
function qrSvg(text) {
  try { const q = window.qrcode(0, 'M'); q.addData(text); q.make(); return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }) } catch (_) { return '' }
}

export default {
  id: 'team',
  title: 'Команда',
  deps: ['users', 'invites', 'audit'],

  head() { return h`<button class="hbtn" data-a="invite" aria-label="Пригласить">${icon('plus')}</button>` },

  render(S, V) {
    const users = S.store.raw('users').slice().sort((a, b) => (a.role === 'owner' ? -1 : b.role === 'owner' ? 1 : 0) || (b.active - a.active) || a.name.localeCompare(b.name))
    const inv = S.store.all('invites').filter((i) => i.uses > 0 && (!i.exp || i.exp > Date.now())).sort((a, b) => b.exp - a.exp)
    return h`<div class="pad">
      <button class="btn big full" data-a="invite">${icon('plus')} Пригласить сотрудника</button>
      <div class="list-title">Сотрудники · ${users.filter((u) => u.active !== false).length}</div>
      <div class="list">${users.map((u) => h`<button class="row nav ${u.active === false ? 'off' : ''}" data-a="user" data-id="${u.id}">
        <span class="ava" style="background:${u.color || colorFor(u.name)}">${initials(u.name)}</span>
        <span class="main"><span class="t">${u.name}${u.id === S.me.id ? ' (вы)' : ''}</span><span class="s">${u.role === 'owner' ? 'Владелец' : u.title || presetTitle(u.preset)} · ${u.username}${u.active === false ? ' · отключён' : u.seen ? ' · был(а) ' + ago(u.seen) : ''}</span></span>
        ${icon('right', 'chev')}</button>`)}</div>
      ${inv.length ? h`<div class="list-title">Действующие приглашения</div><div class="list">${inv.map((i) => h`<button class="row nav" data-a="showInvite" data-id="${i.id}">${icon('key')}<span class="main"><span class="t">${fmtCode(i.code)} · ${i.title || presetTitle(i.preset)}</span><span class="s">ещё ${i.uses} ${plural(i.uses, 'вход', 'входа', 'входов')} · до ${fdate(i.exp)}</span></span>${icon('right', 'chev')}</button>`)}</div>` : ''}
      <div class="list">
        <button class="row nav" data-a="audit">${icon('history')}<span class="main"><span class="t">Журнал действий</span><span class="s">Кто удалял и менял чеки, цены, остатки, права</span></span>${icon('right', 'chev')}</button>
      </div>
      <p class="hint">Сотрудники входят по логину и паролю, телефон и почта не нужны. Отключённый сотрудник сразу теряет доступ, а данные на его телефоне стираются при следующем подключении.</p>
    </div>`
  },

  actions: {
    invite: (el, S) => inviteSheet(S),
    showInvite: (el, S) => showInvite(S, S.store.get('invites', el.dataset.id)),
    user: (el, S) => userSheet(S, el.dataset.id),
    audit: (el, S) => auditSheet(S),
  },
}

/* ---------------- Приглашение ---------------- */
function inviteSheet(S) {
  const st = { preset: 'barista', perms: new Set(PRESETS[0].perms), title: 'Бариста', uses: 1, days: 7 }
  sheet({
    title: 'Пригласить',
    tall: true,
    render: () => h`
      <div class="list-title">Роль</div>
      <div class="presets">${PRESETS.map((p) => h`<button class="preset ${st.preset === p.k ? 'on' : ''}" data-a="preset" data-k="${p.k}"><b>${p.t}</b><small>${p.d}</small></button>`)}</div>
      ${permsEditor(st.perms)}
      <div class="field"><label>Должность (видна в команде)</label><input value="${st.title}" data-i="title" maxlength="40"></div>
      <div class="two">
        <div class="field"><label>Сколько человек</label><div class="seg">${[1, 3, 10].map((n) => h`<button class="${st.uses === n ? 'on' : ''}" data-a="uses" data-v="${n}">${n}</button>`)}</div></div>
        <div class="field"><label>Действует</label><div class="seg">${[1, 7, 30].map((n) => h`<button class="${st.days === n ? 'on' : ''}" data-a="days" data-v="${n}">${n} дн.</button>`)}</div></div>
      </div>
      <button class="btn big full" data-a="go" data-once>Создать приглашение</button>`,
    actions: {
      preset: (el, sh) => { const p = PRESETS.find((x) => x.k === el.dataset.k); st.preset = p.k; if (p.k !== 'custom') { st.perms = new Set(p.perms); st.title = p.t } sh.update() },
      perm: (el, sh) => { el.checked ? st.perms.add(el.dataset.k) : st.perms.delete(el.dataset.k); st.preset = matchPreset(st.perms) },
      title: (el) => { st.title = el.value },
      uses: (el, sh) => { st.uses = +el.dataset.v; sh.update() },
      days: (el, sh) => { st.days = +el.dataset.v; sh.update() },
      go: async (el, sh) => {
        const code = inviteCode()
        const inv = await S.create('invites', { code, preset: st.preset, perms: permStr([...st.perms]), title: st.title.trim() || presetTitle(st.preset), uses: st.uses, exp: Date.now() + st.days * 86400000, cby: S.me.id, used: [] })
        sh.close(); haptic('success')
        showInvite(S, inv)
      },
    },
  })
}
function matchPreset(perms) {
  const s = [...perms].sort().join('|')
  const p = PRESETS.find((x) => x.k !== 'custom' && [...x.perms].sort().join('|') === s)
  return p ? p.k : 'custom'
}
function permsEditor(set, disabled) {
  const groups = [...new Set(PERMS.map((p) => p.g))]
  return h`<details class="perms" ${disabled ? 'open' : ''}><summary>Права подробно · ${set.size} из ${PERMS.length}</summary>
    ${groups.map((g) => h`<div class="list-title">${g}</div><div class="list">${PERMS.filter((p) => p.g === g).map((p) => h`<label class="row switch-row"><span class="main"><span class="t">${p.t}</span><span class="s">${p.d}</span></span><input type="checkbox" class="switch" data-i="perm" data-k="${p.k}" ${set.has(p.k) ? 'checked' : ''} ${disabled ? 'disabled' : ''}></label>`)}</div>`)}
  </details>`
}

async function showInvite(S, inv) {
  if (!inv) return
  const link = inviteLink(S, inv.code)
  let svg = ''
  try { await loadQR(); svg = qrSvg(link) } catch (_) {}
  sheet({
    title: 'Приглашение',
    render: () => h`
      <div class="invite-card">
        ${svg ? h`<div class="qr">${raw(svg)}</div>` : ''}
        <div class="code">${fmtCode(inv.code)}</div>
        <div class="sub">${inv.title || presetTitle(inv.preset)} · ещё ${inv.uses} ${plural(inv.uses, 'вход', 'входа', 'входов')} · до ${fdate(inv.exp)}</div>
      </div>
      <p class="hint">Пусть сотрудник наведёт камеру на QR-код или откроет ссылку. Можно и вручную: «У меня есть приглашение» → адрес облака и код.</p>
      <div class="btns"><button class="btn" data-a="share">${icon('share')} Отправить ссылку</button><button class="btn sec" data-a="copy">${icon('copy')} Копировать</button></div>
      <button class="btn ghost full danger-t" data-a="revoke">Отозвать приглашение</button>`,
    actions: {
      share: async () => { const r = await shareText('Приглашение в ' + S.settings.name, `Вас приглашают в ${S.settings.name}. Откройте ссылку и придумайте пароль:\n${link}\n\nКод: ${fmtCode(inv.code)}`); if (r === 'copied') toast('Ссылка скопирована') },
      copy: async () => { try { await navigator.clipboard.writeText(link); toast('Ссылка скопирована') } catch (_) { toast('Не удалось скопировать', { kind: 'err' }) } },
      revoke: async (el, sh) => { if (!(await confirmDlg('Отозвать приглашение?', 'По этому коду больше нельзя будет войти.', 'Отозвать', true))) return; await S.remove('invites', inv.id); sh.close(); toast('Приглашение отозвано') },
    },
  })
}

/* ---------------- Сотрудник ---------------- */
function userSheet(S, id) {
  const u0 = S.store.get('users', id)
  if (!u0) return
  const isMe = id === S.me.id, isOwner = u0.role === 'owner'
  const st = { perms: new Set(permList(u0.perms)), preset: u0.preset || matchPreset(new Set(permList(u0.perms))), title: u0.title || '' }
  const sh = sheet({
    title: u0.name,
    tall: true,
    head: () => (!isOwner ? h`<button class="btn sm" data-a="save">Сохранить</button>` : ''),
    render: () => {
      const u = S.store.get('users', id) || u0
      if (isOwner) return h`<div class="me-card"><div class="ava lg" style="background:${u.color || colorFor(u.name)}">${initials(u.name)}</div><div><div class="me-name">${u.name}</div><div class="sub">Владелец · ${u.username}</div></div></div>
        <p class="hint">У владельца все права. ${isMe ? 'Сменить главный пароль можно в настройках профиля.' : ''}</p>`
      return h`
        <div class="me-card"><div class="ava lg" style="background:${u.color || colorFor(u.name)}">${initials(u.name)}</div><div><div class="me-name">${u.name}</div><div class="sub">${u.username}${u.seen ? ' · был(а) ' + ago(u.seen) : ''}</div></div></div>
        ${u.active === false ? h`<div class="banner warn">${icon('lock')}<span>Доступ отключён</span><button class="btn sm" data-a="enable">Включить</button></div>` : ''}
        <div class="field"><label>Должность</label><input value="${st.title}" data-i="title" maxlength="40"></div>
        <div class="list-title">Роль</div>
        <div class="presets">${PRESETS.map((p) => h`<button class="preset ${st.preset === p.k ? 'on' : ''}" data-a="preset" data-k="${p.k}"><b>${p.t}</b><small>${p.d}</small></button>`)}</div>
        ${permsEditor(st.perms)}
        <div class="list">
          <button class="row nav" data-a="pass">${icon('key')}<span class="main"><span class="t">Задать новый пароль</span><span class="s">Если сотрудник забыл пароль</span></span>${icon('right', 'chev')}</button>
          ${u.active !== false ? h`<button class="row nav" data-a="disable">${icon('lock')}<span class="main"><span class="t">Отключить доступ</span><span class="s">Временно, например на время отпуска или увольнения</span></span>${icon('right', 'chev')}</button>` : ''}
          ${S.isOwner && u.active !== false ? h`<button class="row nav" data-a="owner">${icon('shield')}<span class="main"><span class="t">Сделать владельцем</span><span class="s">Передать главные права этому сотруднику</span></span>${icon('right', 'chev')}</button>` : ''}
        </div>
        <button class="btn ghost full danger-t" data-a="remove">${icon('trash')} Удалить из команды</button>`
    },
    actions: {
      title: (el) => { st.title = el.value },
      preset: (el, sh) => { const p = PRESETS.find((x) => x.k === el.dataset.k); st.preset = p.k; if (p.k !== 'custom') { st.perms = new Set(p.perms); st.title = st.title && !PRESETS.some((x) => x.t === st.title) ? st.title : p.t } sh.update() },
      perm: (el) => { el.checked ? st.perms.add(el.dataset.k) : st.perms.delete(el.dataset.k); st.preset = matchPreset(st.perms) },
      save: async (el, sh) => {
        await S.update('users', id, { perms: permStr([...st.perms]), preset: st.preset, title: st.title.trim() })
        sh.close(); haptic('success'); toast('Права сохранены. Сотрудник увидит изменения сразу.')
      },
      pass: async () => {
        const p = await promptDlg('Новый пароль для ' + u0.name, 'Минимум 6 символов. Сообщите его сотруднику лично.', { type: 'text' }, 'Задать')
        if (!p) return
        try { await S.backend.call('/api/astord/member/password', { id, password: p }); toast('Пароль изменён') } catch (e) { toast(humanError(e), { kind: 'err' }) }
      },
      disable: async (el, sh) => { if (!(await confirmDlg('Отключить ' + u0.name + '?', 'Доступ закроется сразу. Включить обратно можно в любой момент.', 'Отключить', true))) return; await S.update('users', id, { active: false }); sh.update(); toast('Доступ отключён') },
      enable: async (el, sh) => { await S.update('users', id, { active: true }); sh.update(); toast('Доступ включён') },
      owner: async (el, sh) => {
        const p = await promptDlg('Передать права владельца', `${u0.name} станет владельцем, а вы — управляющим. Введите главный пароль для подтверждения.`, { type: 'password' }, 'Передать')
        if (!p) return
        try { await S.backend.call('/api/astord/owner/transfer', { id, password: p }); sh.close(); toast('Права владельца переданы'); S.backend.sync('owner') } catch (e) { toast(humanError(e), { kind: 'err' }) }
      },
      remove: async (el, sh) => {
        if (!(await confirmDlg('Удалить ' + u0.name + ' из команды?', 'Аккаунт удалится. Его продажи останутся в отчётах. Вернуть можно только новым приглашением.', 'Удалить', true))) return
        try { await S.backend.pb.collection('users').delete(id); await S.store.del('users', [id]); sh.close(); toast('Сотрудник удалён') } catch (e) { toast(humanError(e), { kind: 'err' }) }
      },
    },
  })
  return sh
}

/* ---------------- Журнал ---------------- */
function auditText(S, a) {
  const i = a.info || {}
  const ch = i.ch || {}
  switch (a.act) {
    case 'sale.delete': return `Удалил(а) чек ${rub(i.total)}: ${i.items || ''}${i.owner && i.owner !== a.by ? ' (пробил(а) ' + S.userName(i.owner) + ')' : ''}`
    case 'sale.restore': return `Вернул(а) удалённый чек ${rub(i.total)}`
    case 'sale.edit': return 'Изменил(а) чек: ' + [ch.total ? `сумма ${rub(ch.total[0])} → ${rub(ch.total[1])}` : '', ch.pay ? 'оплата изменена' : '', ch.items ? `состав «${ch.items[0]}» → «${ch.items[1]}»` : '', ch.ts ? 'время изменено' : ''].filter(Boolean).join(', ')
    case 'stock.inventory': { const ing = S.store.get('ingredients', i.ing); return `Инвентаризация: ${ingName(S, i.ing)} = ${fqty(i.qty, ing ? ing.unit : '')}` }
    case 'stock.edit': return `Изменил(а) запись склада: ${ingName(S, i.ing)}`
    case 'stock.delete': return `Отменил(а) запись склада: ${ingName(S, i.ing)}`
    case 'menu.price': return `Цены «${i.name}»: ${i.before} → ${i.after}`
    case 'menu.stop': return `Поставил(а) на стоп: ${i.name}`
    case 'menu.unstop': return `Снял(а) со стопа: ${i.name}`
    case 'menu.delete': return `Удалил(а) из меню: ${i.name}`
    case 'team.join': return `${i.name} присоединился(ась) к команде (${i.title || 'сотрудник'})`
    case 'team.perms': return `Изменены права: ${i.name}${i.title ? ' (' + i.title + ')' : ''}`
    case 'team.enable': return `Включён доступ: ${i.name}`
    case 'team.disable': return `Отключён доступ: ${i.name}`
    case 'team.remove': return `Удалён из команды: ${i.name}`
    case 'team.password': return `Задан новый пароль: ${i.name}`
    case 'team.owner': return `Права владельца переданы: ${i.to}`
    case 'team.invite': return `Создано приглашение: ${i.title || ''}`
    case 'expense.delete': return `Удалил(а) расход ${rub(i.amount)} (${i.cat})`
    case 'data.recompute': return 'Пересчёт склада и отчётов'
    default: return a.act
  }
}
function auditSheet(S) {
  const st = { f: 'all' }
  const FILTERS = [['all', 'Все'], ['sale', 'Чеки'], ['stock', 'Склад'], ['menu', 'Меню'], ['team', 'Команда']]
  const off = window.App.watch((c) => { if (c.has('audit')) sh.update() })
  const sh = sheet({
    title: 'Журнал действий',
    tall: true,
    onClose: off,
    render: () => {
      const list = S.store.all('audit').filter((a) => st.f === 'all' || a.act.startsWith(st.f)).sort((a, b) => b.ts - a.ts).slice(0, 200)
      return h`<div class="chips">${FILTERS.map(([k, t]) => h`<button class="chip ${st.f === k ? 'on' : ''}" data-a="f" data-k="${k}">${t}</button>`)}</div>
        ${list.length ? h`<div class="list">${list.map((a) => h`<div class="row audit ${a.act.endsWith('delete') ? 'danger' : ''}"><span class="main"><span class="t">${auditText(S, a)}</span><span class="s">${S.userName(a.by)} · ${fdt(a.ts)}</span></span></div>`)}</div>`
          : h`<div class="empty">${icon('history')}<div>Записей нет</div></div>`}
        <p class="hint">Журнал ведёт сервер — его нельзя изменить из приложения. Хранятся последние полтора месяца на устройстве.</p>`
    },
    actions: { f: (el, sh) => { st.f = el.dataset.k; sh.update() } },
  })
}
