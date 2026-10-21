// Смена: открытие с наличными, внесения и изъятия, закрытие с пересчётом кассы, история смен.
import { h } from '../ui/dom.js'
import { icon } from '../ui/icons.js'
import { sheet, toast, haptic, promptDlg } from '../ui/ui.js'
import { rub, num, ftime, fdt, dur, fdate, shareText } from '../core/util.js'
import { currentShift, openShift, closeShift, shiftOp, shiftSummary } from '../core/model.js'
import { payTitle } from '../core/perms.js'

export function shiftOpenSheet(S) {
  const last = S.store.all('shifts').filter((s) => s.by === S.me.id && s.closed).sort((a, b) => b.closed - a.closed)[0]
  sheet({
    title: 'Открыть смену',
    render: () => h`<p class="hint">Пересчитайте наличные в кассе на начало смены.${last ? ' В прошлый раз при закрытии было ' + rub(last.cash1) + '.' : ''}</p>
      <div class="field"><label>Наличные в кассе, ₽</label><input name="cash" inputmode="decimal" value="${last ? last.cash1 : ''}" data-enter="go"></div>
      <button class="btn big full" data-a="go" data-once>Открыть смену</button>`,
    focus: '[name=cash]',
    actions: {
      go: async (el, sh) => { await openShift(S, num(sh.val('cash'))); sh.close(); haptic('success'); toast('Смена открыта. Хорошей работы!') },
    },
  })
}

function zText(S, sh, sum) {
  const lines = [
    `${S.settings.name} — смена ${S.userName(sh.by)}`,
    `${fdate(sh.opened)} ${ftime(sh.opened)}–${sh.closed ? ftime(sh.closed) : 'сейчас'}`,
    `Чеков: ${sum.n}, напитков: ${sum.cups}`,
    `Выручка: ${rub(sum.rev)}`,
    `  наличные ${rub(sum.cash || 0)} · карта ${rub(sum.card || 0)} · перевод ${rub(sum.transfer || 0)}`,
    `Наличные: начало ${rub(sh.cash0)}, ожидалось ${rub(sum.expected)}${sh.closed ? `, по факту ${rub(sh.cash1)} (${sum.diff >= 0 ? '+' : ''}${rub(sum.diff)})` : ''}`,
  ]
  return lines.join('\n')
}

export default {
  id: 'shift',
  title: 'Смена',
  deps: ['shifts', 'sales'],

  render(S, V) {
    const sh = currentShift(S)
    const hist = S.store.all('shifts').filter((s) => s.closed && (s.by === S.me.id || S.can('reports'))).sort((a, b) => b.opened - a.opened).slice(0, 30)
    const sum = sh ? shiftSummary(sh, memSales(S, sh)) : null
    V.sum = sum
    return h`<div class="pad">
      ${sh ? h`
        <div class="card shift-card">
          <div class="shift-top"><span class="dot live"></span><b>Смена открыта</b><span class="sub">с ${ftime(sh.opened)} · ${dur(Date.now() - sh.opened)}</span></div>
          ${sum ? h`<div class="kpis">
            <div class="kpi"><div class="k">Выручка</div><div class="v">${rub(sum.rev)}</div><div class="d">${sum.n} чек. · ${sum.cups} напит.</div></div>
            <div class="kpi"><div class="k">Наличных в кассе</div><div class="v">${rub(sum.expected)}</div><div class="d">начало ${rub(sh.cash0)}${sum.ops ? ' · ' + (sum.ops > 0 ? '+' : '') + rub(sum.ops) : ''}</div></div>
          </div>
          <div class="list">${['cash', 'card', 'transfer'].map((k) => h`<div class="row"><span class="main"><span class="t">${payTitle(k)}</span></span><b class="end">${rub(sum[k] || 0)}</b></div>`)}</div>` : h`<div class="sub">Считаем…</div>`}
          ${(sh.ops || []).length ? h`<div class="list-title">Внесения и изъятия</div><div class="list">${sh.ops.map((o) => h`<div class="row"><span class="main"><span class="t">${o.note || (o.amt > 0 ? 'Внесение' : 'Изъятие')}</span><span class="s">${ftime(o.ts)}</span></span><b class="end ${o.amt < 0 ? 'neg' : ''}">${o.amt > 0 ? '+' : ''}${rub(o.amt)}</b></div>`)}</div>` : ''}
          <div class="btns"><button class="btn sec" data-a="op" data-v="1">${icon('plus')} Внесение</button><button class="btn sec" data-a="op" data-v="-1">${icon('minus')} Изъятие</button></div>
          <button class="btn big full" data-a="close">Закрыть смену</button>
        </div>`
        : h`<div class="empty big">${icon('clock')}<div><b>Смена не открыта</b></div><div class="sub">Откройте смену — приложение посчитает, сколько наличных должно быть в кассе.</div><button class="btn big" data-a="open">Открыть смену</button></div>`}
      ${hist.length ? h`<div class="list-title">История смен</div><div class="list">${hist.map((s) => h`<button class="row nav" data-a="hist" data-id="${s.id}">
        <span class="main"><span class="t">${fdate(s.opened)}, ${ftime(s.opened)}–${ftime(s.closed)}${s.by !== S.me.id ? ' · ' + S.userName(s.by) : ''}</span>
        <span class="s">${rub((s.sum || {}).rev || 0)} · ${(s.sum || {}).n || 0} чек.</span></span>
        ${(s.sum || {}).diff ? h`<span class="tag ${s.sum.diff < 0 ? 'bad' : 'warn'}">${s.sum.diff > 0 ? '+' : ''}${rub(s.sum.diff)}</span>` : h`<span class="tag good">сошлось</span>`}${icon('right', 'chev')}</button>`)}</div>` : ''}
    </div>`
  },


  actions: {
    open: (el, S) => shiftOpenSheet(S),
    op: async (el, S, V) => {
      const sh = currentShift(S); if (!sh) return
      const sign = +el.dataset.v
      const amt = await promptDlg(sign > 0 ? 'Внесение в кассу' : 'Изъятие из кассы', 'Сумма, ₽', { mode: 'decimal' })
      if (amt === null || !num(amt)) return
      const note = await promptDlg('Комментарий', 'Например: размен, инкассация, оплата поставщику', { placeholder: 'необязательно' })
      await shiftOp(S, sh, sign * Math.abs(num(amt)), note || '')
      haptic()
    },
    close: (el, S, V) => closeSheet(S, V),
    hist: (el, S) => histSheet(S, el.dataset.id),
  },
}

// продажи текущей смены — из памяти (последние недели всегда загружены)
function memSales(S, sh) {
  return S.store.all('sales').filter((s) => s.by === sh.by && (s.shift === sh.id || (!s.shift && s.ts >= sh.opened)))
}

function closeSheet(S, V) {
  const sh = currentShift(S); if (!sh) return
  const sum = V.sum || { expected: sh.cash0 }
  sheet({
    title: 'Закрыть смену',
    render: () => h`<p class="hint">Пересчитайте наличные в кассе. По расчёту должно быть <b>${rub(sum.expected)}</b>.</p>
      <div class="field"><label>Наличные в кассе, ₽</label><input name="cash" inputmode="decimal" data-i="cash"></div>
      <div class="diff-out"></div>
      <div class="field"><label>Комментарий</label><input name="note" placeholder="необязательно"></div>
      <button class="btn big full" data-a="go" data-once>Закрыть смену</button>`,
    focus: '[name=cash]',
    actions: {
      cash: (el, s2) => {
        const v = el.value.trim(), out = s2.find('.diff-out')
        if (!v) { out.innerHTML = ''; return }
        const d = num(v) - sum.expected
        out.className = 'diff-out ' + (Math.abs(d) < 1 ? 'ok' : d < 0 ? 'bad' : 'warn')
        out.textContent = Math.abs(d) < 1 ? 'Касса сошлась' : d < 0 ? 'Недостача ' + rub(-d) : 'Излишек ' + rub(d)
      },
      go: async (el, s2) => {
        const v = s2.val('cash')
        if (v === '') return toast('Введите сумму в кассе', { kind: 'err' })
        const done = await closeShift(S, sh, num(v), s2.val('note'))
        s2.close(); haptic('success')
        histSheet(S, done.id, true)
      },
    },
  })
}

function histSheet(S, id, justClosed) {
  const s = S.store.get('shifts', id)
  if (!s) return
  const sum = s.sum || {}
  sheet({
    title: justClosed ? 'Смена закрыта' : 'Смена ' + fdate(s.opened),
    render: () => h`
      <div class="sub">${S.userName(s.by)} · ${fdt(s.opened)} – ${ftime(s.closed)} (${dur(s.closed - s.opened)})</div>
      <div class="kpis">
        <div class="kpi"><div class="k">Выручка</div><div class="v">${rub(sum.rev || 0)}</div><div class="d">${sum.n || 0} чек. · ${sum.cups || 0} напит.</div></div>
        <div class="kpi"><div class="k">Касса</div><div class="v ${sum.diff < 0 ? 'neg' : ''}">${Math.abs(sum.diff || 0) < 1 ? 'сошлась' : (sum.diff > 0 ? '+' : '') + rub(sum.diff)}</div><div class="d">ожидалось ${rub(sum.expected || 0)}, факт ${rub(s.cash1)}</div></div>
      </div>
      <div class="list">${['cash', 'card', 'transfer'].map((k) => h`<div class="row"><span class="main"><span class="t">${payTitle(k)}</span></span><b class="end">${rub(sum[k] || 0)}</b></div>`)}</div>
      ${s.note ? h`<div class="card">${s.note}</div>` : ''}
      <button class="btn sec full" data-a="share">${icon('share')} Отправить отчёт</button>`,
    actions: {
      share: async () => { const r = await shareText('Смена', zText(S, s, sum)); if (r === 'copied') toast('Отчёт скопирован') },
    },
  })
}
