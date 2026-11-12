/*
 * ASTORD — общая бизнес-логика.
 * Один и тот же файл работает в приложении (браузер) и на сервере (PocketBase pb_hooks),
 * поэтому склад и отчёты считаются одинаково везде.
 * Пишем на «консервативном» JS (без ?. ?? и object spread) — это требование серверного движка.
 */
(function (root) {
  'use strict';

  var SYR = '@syrup';           // в рецептуре: «сироп на выбор гостя»
  var USED_DAYS = 21;           // сколько дней хранить расход по дням в записи склада

  function num(v) { v = +v; return isFinite(v) ? v : 0; }
  function rq(n) { return Math.round(n * 1000) / 1000; }      // количества
  function rm(n) { return Math.round(n * 100) / 100; }        // деньги
  function isObj(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
  function obj(v) {
    if (!v) return {};
    if (typeof v === 'string') { try { v = JSON.parse(v); } catch (e) { return {}; } }
    return isObj(v) ? v : {};
  }
  function arr(v) {
    if (!v) return [];
    if (typeof v === 'string') { try { v = JSON.parse(v); } catch (e) { return []; } }
    return Array.isArray(v) ? v : [];
  }

  /* ---------- Склад ---------- */

  // Расход по чеку: { ingId: -qty }. Удалённый чек ничего не списывает.
  function saleDelta(sale) {
    var out = {};
    if (!sale || sale.deleted) return out;
    var u = obj(sale.use);
    for (var k in u) { var q = num(u[k]); if (q) out[k] = -q; }
    return out;
  }

  // Движение склада (кроме инвентаризации 'set'): { ingId: delta }
  function moveDelta(m) {
    var out = {};
    if (!m || m.deleted || !m.ing) return out;
    var q = num(m.qty);
    if (m.type === 'in') out[m.ing] = q;
    else if (m.type === 'out' || m.type === 'waste') out[m.ing] = -q;
    else if (m.type === 'prep') {
      out[m.ing] = q;
      var u = obj(m.use);
      for (var k in u) out[k] = (out[k] || 0) - num(u[k]);
    }
    return out;
  }

  // Применить изменение к записи склада с учётом инвентаризации:
  // всё, что было ДО последней инвентаризации (ts <= anchor), уже учтено пересчётом.
  function stockApply(st, delta, ts) {
    if (!delta) return false;
    if (num(ts) <= num(st.anchor)) return false;
    st.qty = rq(num(st.qty) + delta);
    return true;
  }

  // Расход по дням (для «хватит на N дней»): used = { 'YYYY-MM-DD': qty }
  function usedAdd(st, day, qty, todayKey) {
    if (!day || !qty) return;
    var used = obj(st.used);
    if (todayKey && day < shiftDay(todayKey, -(USED_DAYS - 1))) { st.used = used; return; }
    used[day] = rq(num(used[day]) + qty);
    if (Math.abs(used[day]) < 1e-9) delete used[day];
    if (todayKey) {
      var min = shiftDay(todayKey, -(USED_DAYS - 1));
      for (var d in used) if (d < min) delete used[d];
    }
    st.used = used;
  }

  // Средний расход в день за последние n дней (по записи склада)
  function usedPerDay(st, todayKey, n) {
    n = n || 7;
    var used = obj(st.used), from = shiftDay(todayKey, -(n - 1)), s = 0;
    for (var d in used) if (d >= from && d <= todayKey) s += num(used[d]);
    return s / n;
  }

  /* ---------- Отчёты (агрегаты по дням) ---------- */

  // Вклад чека в дневной отчёт
  function dayContrib(sale) {
    if (!sale || sale.deleted) return null;
    var items = arr(sale.items), sub = 0, cups = 0, it = {}, i, x, q, key;
    for (i = 0; i < items.length; i++) { x = items[i]; sub += num(x.q) * num(x.pr); }
    var total = num(sale.total), k = sub > 0 ? total / sub : 0;
    for (i = 0; i < items.length; i++) {
      x = items[i]; q = num(x.q); key = (x.p || '?') + '|' + (x.k || '');
      if (!it[key]) it[key] = [0, 0];
      it[key][0] += q; it[key][1] = rm(it[key][1] + q * num(x.pr) * k);
      cups += q;
    }
    var c = { n: 1, rev: rm(total), disc: rm(num(sale.disc)), cups: cups, togo: sale.togo ? 1 : 0,
      pay: {}, hr: {}, it: it, by: {} };
    c.pay[sale.pay || 'other'] = rm(total);
    c.hr[String(num(sale.h))] = rm(total);
    c.by[sale.by || '?'] = [1, rm(total)];
    return c;
  }

  // target += sign * src (рекурсивно, нули удаляются)
  function dayAdd(t, src, sign) {
    if (!src) return t;
    for (var k in src) {
      var v = src[k];
      if (typeof v === 'number') {
        var r = rm(num(t[k]) + sign * v);
        if (r === 0 && k !== 'n' && k !== 'rev') delete t[k]; else t[k] = r;
      } else if (Array.isArray(v)) {
        var a = Array.isArray(t[k]) ? t[k] : [], allZero = true;
        for (var j = 0; j < v.length; j++) { a[j] = rm(num(a[j]) + sign * num(v[j])); if (a[j] !== 0) allZero = false; }
        if (allZero) delete t[k]; else t[k] = a;
      } else if (isObj(v)) {
        var o = isObj(t[k]) ? t[k] : {};
        dayAdd(o, v, sign);
        if (Object.keys(o).length) t[k] = o; else delete t[k];
      }
    }
    return t;
  }

  function emptyDay() { return { n: 0, rev: 0 }; }

  /* ---------- Рецептуры ---------- */

  // Расход ингредиентов на позицию чека: {ingId: qty}
  // product.sizes[].r — рецептура (может содержать SYR), pk — упаковка «с собой»
  function itemUse(product, sizeKey, syrupId, qty, togo, syrupMl) {
    var out = {}, size = null, i;
    if (!product) return out;
    var sizes = arr(product.sizes);
    for (i = 0; i < sizes.length; i++) if (sizes[i].k === sizeKey) { size = sizes[i]; break; }
    if (!size) return out;
    var r = obj(size.r), q = num(qty) || 1, k;
    for (k in r) {
      var v = num(r[k]);
      if (!v) continue;
      if (k === SYR) { if (syrupId) out[syrupId] = rq(num(out[syrupId]) + v * q); }
      else out[k] = rq(num(out[k]) + v * q);
    }
    // сироп «по желанию гостя»: объём задан у размера (по тех. карте), иначе — общий из настроек
    if (product.syr && syrupId && r[SYR] == null) out[syrupId] = rq(num(out[syrupId]) + (num(size.syr) || num(syrupMl) || 10) * q);
    if (togo) { var pk = obj(size.pk); for (k in pk) if (num(pk[k])) out[k] = rq(num(out[k]) + num(pk[k]) * q); }
    return out;
  }

  function mergeUse(a, b) { for (var k in b) { a[k] = rq(num(a[k]) + num(b[k])); if (!a[k]) delete a[k]; } return a; }

  /* ---------- Даты ---------- */
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function dayKey(d) { d = d instanceof Date ? d : new Date(d); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function shiftDay(key, n) {
    var p = String(key).split('-'), d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + n));
    return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
  }

  var Engine = {
    SYR: SYR, USED_DAYS: USED_DAYS,
    num: num, rq: rq, rm: rm, obj: obj, arr: arr,
    saleDelta: saleDelta, moveDelta: moveDelta, stockApply: stockApply,
    usedAdd: usedAdd, usedPerDay: usedPerDay,
    dayContrib: dayContrib, dayAdd: dayAdd, emptyDay: emptyDay,
    itemUse: itemUse, mergeUse: mergeUse,
    dayKey: dayKey, shiftDay: shiftDay
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = Engine;
  else root.Engine = Engine;
})(typeof globalThis !== 'undefined' ? globalThis : this);
