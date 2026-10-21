// Права, роли-шаблоны, модули (функции) и разделы приложения.

export const PERMS = [
  { k: 'sell', t: 'Касса', d: 'Пробивать чеки, открывать и закрывать свою смену', g: 'Продажи' },
  { k: 'salesown', t: 'Исправлять свои чеки', d: 'Менять и удалять свои чеки за сегодня', g: 'Продажи' },
  { k: 'salesall', t: 'Исправлять любые чеки', d: 'Менять и удалять чеки всех сотрудников за любой день', g: 'Продажи' },
  { k: 'discount', t: 'Скидки', d: 'Делать скидку в чеке', g: 'Продажи' },
  { k: 'reports', t: 'Выручка и отчёты', d: 'Видеть выручку, все чеки, продажи по сотрудникам', g: 'Данные' },
  { k: 'finance', t: 'Финансы', d: 'Себестоимость, прибыль, фудкост, расходы, закупочные цены', g: 'Данные' },
  { k: 'stock', t: 'Склад: просмотр', d: 'Видеть остатки и историю движений', g: 'Склад' },
  { k: 'stockedit', t: 'Склад: приход и списание', d: 'Приход, списание, инвентаризация, заготовки', g: 'Склад' },
  { k: 'stockmanage', t: 'Склад: позиции', d: 'Добавлять, переименовывать и удалять позиции склада', g: 'Склад' },
  { k: 'menuedit', t: 'Меню и тех. карты', d: 'Менять цены, рецептуры, добавлять напитки', g: 'Меню' },
  { k: 'stoplist', t: 'Стоп-лист', d: 'Ставить напитки «нет в наличии»', g: 'Меню' },
  { k: 'tasksmanage', t: 'Задачи для всех', d: 'Создавать и менять задачи и чек-листы смены', g: 'Команда' },
]
export const PERM_KEYS = PERMS.map((p) => p.k)

export const PRESETS = [
  { k: 'barista', t: 'Бариста', d: 'Касса, свои чеки, остатки, стоп-лист', perms: ['sell', 'salesown', 'stock', 'stoplist'] },
  { k: 'senior', t: 'Старший бариста', d: 'Плюс скидки, приход и списание, задачи для всех', perms: ['sell', 'salesown', 'discount', 'stock', 'stockedit', 'stoplist', 'tasksmanage'] },
  { k: 'manager', t: 'Управляющий', d: 'Всё, кроме команды и настроек кофейни', perms: PERM_KEYS.slice() },
  { k: 'viewer', t: 'Партнёр / бухгалтер', d: 'Только смотрит: отчёты, финансы, склад', perms: ['reports', 'finance', 'stock'] },
  { k: 'custom', t: 'Свой набор', d: 'Отметьте права вручную', perms: [] },
]
export const presetTitle = (k) => (k === 'owner' ? 'Владелец' : (PRESETS.find((p) => p.k === k) || {}).t || 'Сотрудник')

export function permStr(list) {
  const set = new Set(list)
  const out = PERM_KEYS.filter((k) => set.has(k))
  return out.length ? '|' + out.join('|') + '|' : ''
}
export function permList(str) { return String(str || '').split('|').filter((x) => PERM_KEYS.includes(x)) }

// Модули — включаются владельцем для всей кофейни
export const MODULES = [
  { k: 'stock', t: 'Склад и автосписание', d: 'Каждый чек списывает ингредиенты по тех. карте' },
  { k: 'syrups', t: 'Выбор сиропа', d: 'На кассе спрашивать, какой сироп добавить' },
  { k: 'togo', t: '«С собой» и упаковка', d: 'Отмечать чек «с собой» — списываются стаканы, крышки, трубочки' },
  { k: 'shifts', t: 'Смены и наличные', d: 'Открытие и закрытие смены, пересчёт кассы, внесения и изъятия' },
  { k: 'change', t: 'Расчёт сдачи', d: 'При оплате наличными считать сдачу' },
  { k: 'discount', t: 'Скидки', d: 'Скидка в чеке (рублями или процентом)' },
  { k: 'park', t: 'Отложенные чеки', d: 'Сохранить заказ и пробить позже' },
  { k: 'stoplist', t: 'Стоп-лист', d: 'Отмечать напитки, которых нет в наличии' },
  { k: 'tasks', t: 'Задачи и чек-листы', d: 'Открытие и закрытие смены, поручения' },
  { k: 'expenses', t: 'Расходы', d: 'Аренда, зарплата, закупки — для чистой прибыли' },
  { k: 'costs', t: 'Себестоимость и фудкост', d: 'Себестоимость напитков, прибыль, фудкост' },
  { k: 'prep', t: 'Заготовки', d: 'Готовить заготовки из сырья со списанием' },
]
export const DEFAULT_MODULES = Object.fromEntries(MODULES.map((m) => [m.k, true]))

export const PAY_TYPES = [
  { k: 'cash', t: 'Наличные' },
  { k: 'card', t: 'Карта' },
  { k: 'transfer', t: 'Перевод' },
]
export const payTitle = (k) => (PAY_TYPES.find((p) => p.k === k) || { t: k }).t

export const EXPENSE_CATS = [
  { k: 'Закупка', stock: true },
  { k: 'Аренда' }, { k: 'Зарплата' }, { k: 'Коммуналка' }, { k: 'Упаковка', stock: true },
  { k: 'Реклама' }, { k: 'Ремонт и техника' }, { k: 'Налоги' }, { k: 'Прочее' },
]
export const isStockExpense = (cat) => !!(EXPENSE_CATS.find((c) => c.k === cat) || {}).stock

export const DEFAULT_SETTINGS = {
  name: 'ASTORD',
  modules: DEFAULT_MODULES,
  syrupMl: 10,
  lowDays: 3,
  consent: { on: false, text: '' },
  pay: ['cash', 'card', 'transfer'],
}

// Разделы приложения: id, название, иконка, условие доступа
export const SECTIONS = [
  { id: 'kassa', t: 'Касса', icon: 'cup', ok: (s) => s.can('sell') },
  { id: 'shift', t: 'Смена', icon: 'clock', ok: (s) => s.can('sell') && s.mod('shifts') },
  { id: 'reports', t: 'Отчёты', icon: 'chart', ok: (s) => s.can('reports') || s.can('sell') },
  { id: 'stock', t: 'Склад', icon: 'box', ok: (s) => s.can('stock') && s.mod('stock') },
  { id: 'menu', t: 'Меню', icon: 'book', ok: () => true },
  { id: 'tasks', t: 'Задачи', icon: 'check', ok: (s) => s.mod('tasks') },
  { id: 'expenses', t: 'Расходы', icon: 'wallet', ok: (s) => s.can('finance') && s.mod('expenses') },
  { id: 'team', t: 'Команда', icon: 'users', ok: (s) => s.isOwner && !s.solo },
  { id: 'settings', t: 'Настройки', icon: 'gear', ok: () => true },
]

export function defaultTabs(s) {
  const want = s.can('reports')
    ? ['kassa', 'reports', 'stock', 'menu']
    : s.can('sell') ? ['kassa', s.mod('shifts') ? 'shift' : 'reports', s.mod('tasks') ? 'tasks' : 'menu', 'menu'] : ['reports', 'stock', 'menu', 'tasks']
  const out = []
  for (const id of want) if (!out.includes(id) && SECTIONS.find((x) => x.id === id).ok(s)) out.push(id)
  for (const x of SECTIONS) if (out.length < 4 && !out.includes(x.id) && x.id !== 'settings' && x.ok(s)) out.push(x.id)
  return out.slice(0, 4)
}
