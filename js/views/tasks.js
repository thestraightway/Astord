// Задачи и чек-листы: открытие и закрытие смены, ежедневные дела, поручения сотрудникам.
import { h } from '../ui/dom.js'
import { icon } from '../ui/icons.js'
import { sheet, toast, haptic, confirmDlg } from '../ui/ui.js'
import { today, ftime, fdate, shiftDay, plural } from '../core/util.js'

const KINDS = [['open', 'Открытие смены'], ['close', 'Закрытие смены'], ['daily', 'Каждый день'], ['once', 'Разовая задача']]
const isDaily = (t) => t.kind !== 'once'
const isDone = (t) => (isDaily(t) ? t.doneday === today() : !!t.done)
const mine = (S, t) => !t.who || t.who === S.me.id
const canEdit = (S, t) => S.can('tasksmanage') || t.cby === S.me.id

export default {
  id: 'tasks',
  title: 'Задачи',
  deps: ['tasks'],

  head(S) { return h`<button class="hbtn" data-a="new" aria-label="Новая задача">${icon('plus')}</button>` },

  render(S, V) {
    const all = S.store.all('tasks').slice().sort((a, b) => (a.sort || 0) - (b.sort || 0) || (a.created || '').localeCompare(b.created || ''))
    const list = V.all ? all : all.filter((t) => mine(S, t))
    const block = (kind, title) => {
      const items = list.filter((t) => t.kind === kind)
      if (!items.length) return ''
      const done = items.filter(isDone).length
      return h`<div class="list-title row-title">${title}<span class="progress-pill ${done === items.length ? 'full' : ''}">${done}/${items.length}</span></div>
        <div class="list">${items.map((t) => row(S, t))}</div>`
    }
    const once = list.filter((t) => t.kind === 'once' && !t.done).sort((a, b) => (a.due || '9').localeCompare(b.due || '9'))
    const doneOnce = list.filter((t) => t.kind === 'once' && t.done).sort((a, b) => b.done - a.done).slice(0, V.showDone ? 50 : 0)
    const doneN = list.filter((t) => t.kind === 'once' && t.done).length
    return h`<div class="pad">
      ${!S.solo && (S.can('tasksmanage') || S.isOwner) ? h`<div class="seg"><button class="${!V.all ? 'on' : ''}" data-a="all" data-v="0">Мои</button><button class="${V.all ? 'on' : ''}" data-a="all" data-v="1">Все</button></div>` : ''}
      ${block('open', 'Открытие смены')}
      ${block('close', 'Закрытие смены')}
      ${block('daily', 'Каждый день')}
      ${once.length ? h`<div class="list-title">Задачи</div><div class="list">${once.map((t) => row(S, t))}</div>` : ''}
      ${doneN ? h`<button class="link center-block" data-a="showDone">${V.showDone ? 'Скрыть выполненные' : 'Показать выполненные (' + doneN + ')'}</button>` : ''}
      ${doneOnce.length ? h`<div class="list">${doneOnce.map((t) => row(S, t))}</div>` : ''}
      ${!list.length ? h`<div class="empty">${icon('check')}<div>Задач нет</div><button class="btn" data-a="new">Добавить задачу</button></div>` : ''}
      <p class="hint">Чек-листы открытия, закрытия и ежедневные дела каждый день начинаются заново.</p>
    </div>`
  },

  actions: {
    all: (el, S, V) => { V.all = el.dataset.v === '1'; window.App.refresh() },
    showDone: (el, S, V) => { V.showDone = !V.showDone; window.App.refresh() },
    tick: async (el, S) => {
      const t = S.store.get('tasks', el.dataset.id)
      if (!t) return
      const done = !isDone(t)
      haptic(done ? 'success' : 'light')
      const patch = isDaily(t) ? { doneday: done ? today() : '', done: done ? Date.now() : 0, doneby: done ? S.me.id : '' } : { done: done ? Date.now() : 0, doneby: done ? S.me.id : '' }
      await S.update('tasks', t.id, patch)
      if (done && isDaily(t)) {
        const left = S.store.all('tasks').filter((x) => x.kind === t.kind && mine(S, x) && !isDone(x)).length
        if (!left) toast(t.kind === 'open' ? 'Кофейня готова к работе ☕' : t.kind === 'close' ? 'Всё убрано. До завтра!' : 'Все дела на сегодня сделаны')
      }
    },
    open: (el, S) => editSheet(S, el.dataset.id),
    new: (el, S) => editSheet(S, null),
  },
}

function row(S, t) {
  const done = isDone(t)
  const meta = []
  if (t.who) meta.push(t.who === S.me.id ? 'для вас' : 'для: ' + S.userName(t.who))
  if (t.kind === 'once' && t.due && !done) meta.push(t.due < today() ? 'просрочено · ' + fdate(t.due) : t.due === today() ? 'сегодня' : 'до ' + fdate(t.due))
  if (done && t.doneby) meta.push((t.doneby === S.me.id ? 'вы' : S.userName(t.doneby)) + ', ' + ftime(t.done))
  return h`<div class="row task ${done ? 'done' : ''}">
    <button class="tick ${done ? 'on' : ''}" data-a="tick" data-id="${t.id}" aria-label="Готово"><span class="tick-c"><svg viewBox="0 0 24 24"><path d="m7 12.5 3.2 3.2L17 9"/></svg></span></button>
    <button class="main task-main" data-a="open" data-id="${t.id}"><span class="t">${t.title}</span>${meta.length || t.note ? h`<span class="s ${t.kind === 'once' && t.due && t.due < today() && !done ? 'warn-t' : ''}">${meta.join(' · ')}${t.note ? (meta.length ? ' · ' : '') + t.note : ''}</span>` : ''}</button>
  </div>`
}

function editSheet(S, id) {
  const src = id ? S.store.get('tasks', id) : null
  const editable = !src || canEdit(S, src)
  const st = src ? Object.assign({}, src) : { title: '', note: '', kind: 'once', who: '', due: '' }
  const users = S.solo ? [] : S.store.all('users').filter((u) => u.active !== false)
  sheet({
    title: id ? (editable ? 'Задача' : st.title) : 'Новая задача',
    head: () => (editable ? h`<button class="btn sm" data-a="save">${id ? 'Сохранить' : 'Добавить'}</button>` : ''),
    render: () => editable ? h`
      <div class="field"><label>Что сделать</label><input value="${st.title}" data-i="f" data-k="title" maxlength="200" placeholder="Например, принять молоко от поставщика"></div>
      <div class="field"><label>Когда</label><div class="seg wrap">${KINDS.map(([k, t]) => h`<button class="${st.kind === k ? 'on' : ''}" data-a="kind" data-v="${k}">${t}</button>`)}</div></div>
      ${st.kind === 'once' ? h`<div class="field"><label>Срок</label><input type="date" value="${st.due}" data-i="f" data-k="due" min="${shiftDay(today(), -365)}"></div>` : ''}
      ${users.length > 1 && (S.can('tasksmanage') || S.isOwner) ? h`<div class="field"><label>Для кого</label><select data-i="f" data-k="who"><option value="">Для всех</option>${users.map((u) => h`<option value="${u.id}" ${st.who === u.id ? 'selected' : ''}>${u.name}</option>`)}</select></div>` : ''}
      <div class="field"><label>Подробности</label><textarea data-i="f" data-k="note" rows="3" placeholder="необязательно">${st.note}</textarea></div>
      ${id ? h`<button class="btn ghost full danger-t" data-a="del">Удалить задачу</button>` : ''}`
      : h`<p>${st.note || 'Без подробностей'}</p><p class="hint">Изменить задачу может её автор или управляющий.</p>`,
    focus: id ? null : '[data-k=title]',
    actions: {
      f: (el) => { st[el.dataset.k] = el.value },
      kind: (el, sh) => { st.kind = el.dataset.v; sh.update() },
      del: async (el, sh) => { if (!(await confirmDlg('Удалить задачу?', '', 'Удалить', true))) return; await S.remove('tasks', id); sh.close() },
      save: async (el, sh) => {
        st.title = (st.title || '').trim()
        if (!st.title) return toast('Напишите, что сделать', { kind: 'err' })
        const data = { title: st.title, note: (st.note || '').trim(), kind: st.kind, who: st.who || '', due: st.kind === 'once' ? st.due || '' : '' }
        if (id) await S.update('tasks', id, data)
        else await S.create('tasks', Object.assign({ done: 0, doneby: '', doneday: '', sort: S.store.all('tasks').length, cby: S.me.id }, data))
        sh.close(); haptic('success'); toast(id ? 'Сохранено' : 'Задача добавлена')
      },
    },
  })
}
export { plural }
