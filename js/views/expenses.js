// Расходы: аренда, зарплата, закупки. Итоги по месяцам и статьям.
import { h } from '../ui/dom.js'
import { icon } from '../ui/icons.js'
import { sheet, toast, haptic, confirmDlg } from '../ui/ui.js'
import { rub, num, r2, today, fdate, dayKey, dayStart, monthName, pct, plural } from '../core/util.js'
import { EXPENSE_CATS, isStockExpense } from '../core/perms.js'
import { ingName } from '../core/model.js'

function monthKey(offset) { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + offset); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') }

export default {
  id: 'expenses',
  title: 'Расходы',
  deps: ['expenses', 'ingredients'],

  head() { return h`<button class="hbtn" data-a="new" aria-label="Новый расход">${icon('plus')}</button>` },

  render(S, V) {
    V.m = V.m ?? 0
    const mk = monthKey(V.m)
    const list = S.store.all('expenses').filter((e) => e.day.startsWith(mk)).sort((a, b) => b.ts - a.ts)
    const total = list.reduce((s, e) => s + num(e.amount), 0)
    const byCat = {}
    for (const e of list) byCat[e.cat] = (byCat[e.cat] || 0) + num(e.amount)
    const cats = Object.entries(byCat).sort((a, b) => b[1] - a[1])
    const opex = list.filter((e) => !isStockExpense(e.cat)).reduce((s, e) => s + num(e.amount), 0)
    const [y, m] = mk.split('-').map(Number)
    return h`<div class="pad">
      <div class="month-nav"><button class="hbtn" data-a="m" data-v="-1">${icon('left')}</button><b>${monthName(m - 1)} ${y}</b><button class="hbtn" data-a="m" data-v="1" ${V.m >= 0 ? 'disabled' : ''}>${icon('right')}</button></div>
      <div class="kpis">
        <div class="kpi"><div class="k">Всего</div><div class="v">${rub(total)}</div><div class="d">${list.length} ${plural(list.length, 'запись', 'записи', 'записей')}</div></div>
        <div class="kpi"><div class="k">Без закупок</div><div class="v">${rub(opex)}</div><div class="d">идёт в чистую прибыль</div></div>
      </div>
      ${cats.length ? h`<div class="card">${cats.map(([c, v]) => h`<div class="cat-line"><span>${c}${isStockExpense(c) ? h` <span class="sub">· на склад</span>` : ''}</span><b>${rub(v)}</b><span class="meter"><span style="width:${pct(v, cats[0][1])}%"></span></span></div>`)}</div>` : ''}
      ${list.length ? h`<div class="list">${list.map((e) => h`<button class="row nav" data-a="open" data-id="${e.id}"><span class="main"><span class="t">${e.cat}${e.note ? ' · ' + e.note : ''}</span><span class="s">${fdate(e.day)} · ${S.userName(e.by)}${e.ing ? ' · ' + ingName(S, e.ing) : ''}</span></span><b class="end">${rub(e.amount)}</b>${icon('right', 'chev')}</button>`)}</div>`
        : h`<div class="empty">${icon('wallet')}<div>В этом месяце расходов нет</div><button class="btn" data-a="new">Добавить расход</button></div>`}
      <p class="hint">Закупки ингредиентов и упаковки не вычитаются из чистой прибыли второй раз — они уже учтены в себестоимости проданных напитков. Закупку удобнее вносить через «Склад → Приход» с суммой.</p>
    </div>`
  },

  actions: {
    m: (el, S, V) => { V.m = Math.min(0, V.m + +el.dataset.v); window.App.refresh() },
    new: (el, S) => editSheet(S, null),
    open: (el, S) => editSheet(S, el.dataset.id),
  },
}

function editSheet(S, id) {
  const src = id ? S.store.get('expenses', id) : null
  const st = src ? Object.assign({}, src) : { cat: 'Аренда', amount: '', note: '', day: today() }
  sheet({
    title: id ? 'Расход' : 'Новый расход',
    head: () => h`<button class="btn sm" data-a="save">Сохранить</button>`,
    render: () => h`
      <div class="field"><label>Сумма, ₽</label><input class="big-input" value="${st.amount}" inputmode="decimal" data-i="f" data-k="amount" placeholder="0"></div>
      <div class="field"><label>Статья</label><div class="chips wrap">${EXPENSE_CATS.map((c) => h`<button class="chip ${st.cat === c.k ? 'on' : ''}" data-a="cat" data-v="${c.k}">${c.k}</button>`)}</div></div>
      <div class="field"><label>Комментарий</label><input value="${st.note}" data-i="f" data-k="note" placeholder="Например, аренда за октябрь"></div>
      <div class="field"><label>Дата</label><input type="date" value="${st.day}" data-i="f" data-k="day" max="${today()}"></div>
      ${st.ing ? h`<p class="hint">Связано с приходом на склад: ${ingName(S, st.ing)}</p>` : ''}
      ${id ? h`<button class="btn ghost full danger-t" data-a="del">Удалить расход</button>` : ''}`,
    focus: id ? null : '[data-k=amount]',
    actions: {
      f: (el) => { st[el.dataset.k] = el.value },
      cat: (el, sh) => { st.cat = el.dataset.v; for (const b of el.parentNode.children) b.classList.toggle('on', b === el) },
      del: async (el, sh) => { if (!(await confirmDlg('Удалить расход?', '', 'Удалить', true))) return; await S.remove('expenses', id); sh.close(); toast('Удалено') },
      save: async (el, sh) => {
        const amount = r2(num(st.amount))
        if (!(amount > 0)) return toast('Введите сумму', { kind: 'err' })
        const day = st.day || today()
        const ts = day === (src && src.day) ? src.ts : day === today() ? Date.now() : dayStart(day) + 12 * 3600000
        const data = { cat: st.cat, amount, note: (st.note || '').trim(), day: dayKey(ts), ts }
        if (id) await S.update('expenses', id, data)
        else await S.create('expenses', Object.assign({ by: S.me.id, ing: '', qty: 0 }, data))
        sh.close(); haptic('success'); toast('Сохранено')
      },
    },
  })
}
