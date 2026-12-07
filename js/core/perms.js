// Права, роли-шаблоны, модули (функции) и разделы приложения.

export const PERMS = [
  { k: 'sell', t: 'Касса', d: 'Пробивать чеки, открывать и закрывать свою смену', g: 'Продажи' },
  { k: 'salesown', t: 'Исправлять свои чеки', d: 'Менять и удалять свои чеки за сегодня', g: 'Продажи' },
  { k: 'salesall', t: 'Исправлять любые чеки', d: 'Менять и удалять чеки всех сотрудников за любой день', g: 'Продажи' },
  { k: 'discount', t: 'Скидки', d: 'Делать скидку в чеке', g: 'Продажи' },
  { k: 'orders', t: 'Онлайн-заказы', d: 'Видеть заказы гостей, принимать, отмечать «готово» и выдавать', g: 'Гости' },
  { k: 'clients', t: 'База гостей', d: 'Смотреть гостей, их историю и карту, оставлять заметки', g: 'Гости' },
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
  { k: 'barista', t: 'Бариста', d: 'Касса, свои чеки, онлайн-заказы, остатки, стоп-лист', perms: ['sell', 'salesown', 'orders', 'stock', 'stoplist'] },
  { k: 'senior', t: 'Старший бариста', d: 'Плюс скидки, гости, приход и списание, задачи для всех', perms: ['sell', 'salesown', 'discount', 'orders', 'clients', 'stock', 'stockedit', 'stoplist', 'tasksmanage'] },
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

// Модули (функции) — включаются владельцем для всей кофейни.
// def — включено по умолчанию, start — что предлагаем на старте, need — без чего не работает, cloud — только с облаком
export const MODULES = [
  { k: 'shifts', g: 'Касса', t: 'Смены и наличные', d: 'Открытие и закрытие смены, пересчёт кассы, внесения и изъятия' },
  { k: 'syrups', g: 'Касса', t: 'Выбор сиропа', d: 'На кассе можно добавить сироп одним нажатием' },
  { k: 'togo', g: 'Касса', t: '«С собой»', d: 'Отмечать чек «с собой»; со складом — списывать стаканы и крышки' },
  { k: 'change', g: 'Касса', t: 'Расчёт сдачи', d: 'При оплате наличными считать сдачу' },
  { k: 'discount', g: 'Касса', t: 'Скидки', d: 'Скидка в чеке (рублями или процентом)' },
  { k: 'park', g: 'Касса', t: 'Отложенные чеки', d: 'Сохранить заказ и пробить позже' },
  { k: 'stoplist', g: 'Касса', t: 'Стоп-лист', d: 'Отмечать напитки, которых нет в наличии' },
  { k: 'orders', g: 'Гости', t: 'Онлайн-заказы', d: 'Гости заказывают по ссылке или QR, вы видите заказ и готовите к их приходу', def: false, start: false, cloud: true },
  { k: 'loyalty', g: 'Гости', t: 'Карта гостя', d: 'Штампы за напитки и подарок за каждый N-й — в онлайн-заказе и на кассе по номеру гостя', def: false, start: false, cloud: true },
  { k: 'stock', g: 'Склад', t: 'Склад и автосписание', d: 'Остатки, приход, инвентаризация; каждый чек списывает ингредиенты по тех. карте', start: false },
  { k: 'prep', g: 'Склад', t: 'Приготовление заготовок', d: 'Партия заготовки списывает сырьё и добавляет заготовку на склад', need: 'stock', start: false },
  { k: 'costs', g: 'Деньги', t: 'Себестоимость и фудкост', d: 'Себестоимость напитков, прибыль, фудкост' },
  { k: 'expenses', g: 'Деньги', t: 'Расходы', d: 'Аренда, зарплата, закупки — для чистой прибыли' },
  { k: 'tasks', g: 'Команда', t: 'Задачи и чек-листы', d: 'Открытие и закрытие смены, поручения' },
]
export const MODULE_GROUPS = ['Касса', 'Гости', 'Склад', 'Деньги', 'Команда']
export const DEFAULT_MODULES = Object.fromEntries(MODULES.map((m) => [m.k, m.def !== false]))
// набор «только начинаем»: всё для кассы и учёта, без склада (его можно включить в любой момент)
export const START_MODULES = Object.fromEntries(MODULES.map((m) => [m.k, m.start !== undefined ? m.start : m.def !== false]))
export const moduleTitle = (k) => (MODULES.find((m) => m.k === k) || { t: k }).t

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

// Онлайн-заказы: часы приёма, время на приготовление, ограничения, напоминания
export const ORDER_DEFAULTS = { from: '08:00', to: '21:00', prep: 10, ahead: true, maxActive: 3, togo: true, here: true, msg: '', tzo: 180, remind: 15, alert: 3, slot: 5 }
export const LOYALTY_DEFAULTS = { every: 7, max: 0 }
export const GUEST_CONSENT_DEFAULTS = { on: true, operator: '', text: '', ver: '1' }

export const DEFAULT_SETTINGS = {
  name: 'ASTORD',
  modules: DEFAULT_MODULES,
  syrupMl: 10,
  lowDays: 3,
  consent: { on: false, text: '' },
  pay: ['cash', 'card', 'transfer'],
  orders: ORDER_DEFAULTS,
  loyalty: LOYALTY_DEFAULTS,
  guestConsent: GUEST_CONSENT_DEFAULTS,
}

// Разделы приложения: id, название, иконка, условие доступа
export const SECTIONS = [
  { id: 'kassa', t: 'Касса', icon: 'cup', ok: (s) => s.can('sell') },
  { id: 'orders', t: 'Заказы', icon: 'bell', ok: (s) => !s.solo && s.can('orders') && s.mod('orders') },
  { id: 'shift', t: 'Смена', icon: 'clock', ok: (s) => s.can('sell') && s.mod('shifts') },
  { id: 'reports', t: 'Отчёты', icon: 'chart', ok: (s) => s.can('reports') || s.can('sell') },
  { id: 'stock', t: 'Склад', icon: 'box', ok: (s) => s.can('stock') && s.mod('stock') },
  { id: 'menu', t: 'Меню', icon: 'book', ok: () => true },
  { id: 'tasks', t: 'Задачи', icon: 'check', ok: (s) => s.mod('tasks') },
  { id: 'expenses', t: 'Расходы', icon: 'wallet', ok: (s) => s.can('finance') && s.mod('expenses') },
  { id: 'guests', t: 'Гости', icon: 'heart', ok: (s) => !s.solo && s.can('clients') && (s.mod('orders') || s.mod('loyalty')) },
  { id: 'team', t: 'Команда', icon: 'users', ok: (s) => s.isOwner && !s.solo },
  { id: 'settings', t: 'Настройки', icon: 'gear', ok: () => true },
]

export function defaultTabs(s) {
  const ord = !s.solo && s.mod('orders') && s.can('orders')
  const want = s.can('reports')
    ? (ord ? ['kassa', 'orders', 'reports', 'menu'] : ['kassa', 'reports', 'stock', 'menu'])
    : s.can('sell') ? ['kassa', ord ? 'orders' : s.mod('shifts') ? 'shift' : 'reports', s.mod('shifts') && ord ? 'shift' : s.mod('tasks') ? 'tasks' : 'menu', 'menu'] : ['reports', 'stock', 'menu', 'tasks']
  const out = []
  for (const id of want) if (!out.includes(id) && SECTIONS.find((x) => x.id === id).ok(s)) out.push(id)
  for (const x of SECTIONS) if (out.length < 4 && !out.includes(x.id) && x.id !== 'settings' && x.ok(s)) out.push(x.id)
  return out.slice(0, 4)
}
