/**
 * 亞洲場次 PR 3：日本四館的場館行事曆 parser（東京巨蛋、K-Arena 橫濱、京瓷巨蛋大阪、LaLa arena TOKYO-BAY）。
 *
 * Dave 選的 option B：四館都「只讀列表頁」，只收標題、日期（列表有寫才收開演時間）、場館、連結。
 * 不抓詳情頁，不收圖片、簡介、內文、票價或洽詢資訊，也不呼叫任何站內 API／ajax。
 * 月份切換都是官網本身的一般網址參數（換參數重新載入整頁，伺服器直接輸出 HTML），不是隱藏 API。
 * 時間一律是日本時間（+09:00，由 timeZones.ts 依國家代碼 JP 決定）。
 */
import * as cheerio from 'cheerio'
import type { CalendarEntry, VenueCalendarParser } from './venueCalendar'
import type { VenueCalendarConfig } from './venueCalendarConfig'
import {
  clean, clock, dateKey, entry, layoutChanged, listEntryCandidate, pad2, sameSiteUrl,
} from './venueCalendarTw'

/**
 * 日文的取消／延期／暫停公告（各館分類篩選都不收 cancelled）。
 * 標題或表演者只要含「中止」「延期」「見合わせ」就不收（寧可漏收，不把延期場次用舊日期上架）：
 * 例如「【公演延期】」「開催延期」「＜公演中止＞」「公演見合わせ」「※延期」。
 */
const JP_CANCELLED = /中止|延期|見合わせ/

function jpEntry(fields: Parameters<typeof entry>[0]): CalendarEntry {
  const e = entry(fields)
  return JP_CANCELLED.test(fields.title) || JP_CANCELLED.test(fields.performer ?? '') ? { ...e, category: 'cancelled' } : e
}

/**
 * 「開場 16:00／開演 18:00」「OPEN 15:30 / START 17:00」→ 開演時間。
 * 一天兩場（例：開演 12:30 開演 17:30）或寫法看不懂 → 不填（不猜）。
 * 「受付開始（時間）」「グッズ販売開始」「物販開始」「入場開始」「発売開始」「配信開始」不是開演；「RESTART」也不算 START。
 */
export function jpShowTime(text: string): string | undefined {
  const times = Array.from(text.matchAll(/(?:開演|(?<![A-Z])START|(?<!受付|販売|物販|入場|発売|配信)開始(?:時間)?)\s*[：:]?\s*(\d{1,2}:\d{2})/gi), (m) => clock(m[1]))
  const unique = Array.from(new Set(times.filter(Boolean)))
  return unique.length === 1 ? unique[0] : undefined
}

/** 今天（場館當地日期）起往後 n 個月的 [年, 月]。 */
function monthsFrom(today: string, n: number): [number, number][] {
  const [y, m] = today.split('-').map(Number)
  return Array.from({ length: n }, (_, i) => [y + Math.floor((m - 1 + i) / 12), (m - 1 + i) % 12 + 1])
}

/** 這頁要的是哪個月（網址參數）；沒有參數回 null。 */
function requestedMonth(pageUrl: string, yearKey: string, monthKey: string): string | null {
  try {
    const params = new URL(pageUrl).searchParams
    const y = Number(params.get(yearKey)), m = Number(params.get(monthKey))
    return y >= 2000 && m >= 1 && m <= 12 ? `${y}-${pad2(m)}` : null
  } catch {
    return null
  }
}

/**
 * 同一頁同一天有兩筆以上 → 片段加序號，讓每筆連結（source_hash）都不同。
 * 已知限制：序號依頁面順序；官網把同一天兩筆的順序對調時，連結會換對象（巨蛋同日兩筆很少見）。
 */
function fragmentIds() {
  const seen = new Map<string, number>()
  return (base: string) => {
    const n = (seen.get(base) ?? 0) + 1
    seen.set(base, n)
    return n === 1 ? base : `${base}-${n}`
  }
}

// ── 東京巨蛋：https://www.tokyo-dome.co.jp/dome/event?date=YYYY-MM-01（每月一頁） ─────────
function tokyoDomePageUrl(config: VenueCalendarConfig, year: number, month: number) {
  return `${config.listUrl}?date=${year}-${pad2(month)}-01`
}

export function parseTokyoDomeList(html: string, pageUrl: string, config: VenueCalendarConfig) {
  const $ = cheerio.load(html)
  // 這頁是哪個月：月份選單的選取值（YYYY-MM）
  const ym = /^(20\d{2})-(\d{2})$/.exec($('select.js-selectDate__select option[selected]').attr('value') ?? '')
  if (!ym || !$('ul.m-link-event').length) layoutChanged('東京巨蛋', '找不到月份選單或行程清單')
  const [, year, month] = ym
  // 官網若忽略月份參數、回了別的月份 → 當成版型改了（不要把別月當成這個月）
  const wanted = /[?&]date=(20\d{2})-(\d{2})-\d{2}/.exec(pageUrl)
  if (wanted && `${wanted[1]}-${wanted[2]}` !== `${year}-${month}`) layoutChanged('東京巨蛋', `要 ${wanted[1]}-${wanted[2]} 卻回了 ${year}-${month}`)
  // 連結固定指向東京巨蛋這個月的行程頁＋日期片段（不收活動頁上的外站連結）
  const monthPage = sameSiteUrl(tokyoDomePageUrl(config, Number(year), Number(month)), config, /^\/dome\/event$/)!
  const ids = fragmentIds()
  const entries: CalendarEntry[] = []
  let fetched = 0
  $('ul.m-link-event > li.m-link-event__item').each((_, item) => {
    const md = /^(\d{1,2})月(\d{1,2})日/.exec(clean($(item).find('.m-link-event__dateText').first().text()))
    const dateStart = md && Number(md[1]) === Number(month) ? dateKey(year, md[1], md[2]) : null
    $(item).find('.m-link-event__contentItem').each((_, content) => {
      fetched++
      const title = clean($(content).find('.m-link-event__titleText').first().text())
      const category = clean($(content).find('.m-badge').first().text())
      const showTime = jpShowTime(clean($(content).find('.m-link-event__time').first().text()))
      if (!dateStart || !title) return
      const detailId = ids(dateStart)
      entries.push(jpEntry({ detailId, sourceUrl: `${monthPage}#${detailId}`, pageUrl, title, category, dateStart, showTime }))
    })
  })
  if (fetched && !entries.length) layoutChanged('東京巨蛋', `有 ${fetched} 筆卻一筆都解析不出來`)
  return { fetched, entries }
}

// ── K-Arena 橫濱：https://k-arena.com/schedule/?y=&m=（每月一頁） ──────────────────────────
function kArenaPageUrl(config: VenueCalendarConfig, year: number, month: number) {
  return `${config.listUrl}?y=${year}&m=${month}`
}

export function parseKArenaList(html: string, pageUrl: string, config: VenueCalendarConfig) {
  const $ = cheerio.load(html)
  // 月份切換列每個月都有；沒有＝版型改了（當月沒有公演則是合法的 0 筆）
  if (!$('.schedule__date-select-list-item').length) layoutChanged('K-Arena 橫濱', '找不到月份切換列')
  const items = $('li.schedule-list-item')
  const wanted = requestedMonth(pageUrl, 'y', 'm')
  if (wanted) {
    // 這頁是哪個月：月份切換列目前選取的那格（data-year／data-month）；官網忽略參數回了別月 → 丟錯
    const active = $('.schedule__date-select-list-item.active').first()
    const y = Number(active.attr('data-year')), m = Number(active.attr('data-month'))
    if (!active.length || !(y >= 2000 && m >= 1 && m <= 12)) layoutChanged('K-Arena 橫濱', '找不到目前選取的月份')
    if (`${y}-${pad2(m)}` !== wanted) layoutChanged('K-Arena 橫濱', `要 ${wanted} 卻回了 ${y}-${pad2(m)}`)
  }
  // 沒有連結的項目（例：「企業利用」）本來就不收，不算進「解析不出來」的分母
  const linked = items.filter((_, item) => $(item).find('a.schedule-list-item__link').length > 0).length
  const entries: CalendarEntry[] = []
  items.each((_, item) => {
    const d = /^(20\d{2})\.(\d{1,2})\.(\d{1,2})\./.exec(clean($(item).find('.schedule-list-item__date').first().text()))
    const dateStart = d ? dateKey(d[1], d[2], d[3]) : null
    // 只收要的那個月（官網若忽略參數回了別的月份，不重複收）
    if (dateStart && wanted && !dateStart.startsWith(wanted)) return
    const sourceUrl = sameSiteUrl($(item).find('a.schedule-list-item__link').attr('href'), config, /^\/schedule\/\d{8}-\d+\/?$/)
    const detailId = sourceUrl ? new URL(sourceUrl).pathname.match(/\/schedule\/(\d{8}-\d+)\/?$/)?.[1] : undefined
    const title = clean($(item).find('.schedule-list-item__title').first().text())
    const performer = clean($(item).find('.schedule-list-item__artist').first().text()) || undefined
    const showTime = jpShowTime(clean($(item).find('.schedule-list-item__open-start').first().text()))
    if (!dateStart || !sourceUrl || !detailId || !title) return
    entries.push(jpEntry({ detailId, sourceUrl, pageUrl, title, category: 'live', dateStart, performer, showTime }))
  })
  if (linked && !entries.length) layoutChanged('K-Arena 橫濱', `有 ${linked} 筆卻一筆都解析不出來`)
  return { fetched: items.length, entries }
}

// ── 京瓷巨蛋大阪：https://www.kyoceradome-osaka.jp/schedule/?yearId=&monthId=（每月一頁） ─────
function kyoceraPageUrl(config: VenueCalendarConfig, year: number, month: number) {
  return `${config.listUrl}?yearId=${year}&monthId=${month}`
}

export function parseKyoceraDomeList(html: string, pageUrl: string, config: VenueCalendarConfig) {
  const $ = cheerio.load(html)
  // 前月／次月切換每個月都有；沒有＝版型改了
  if (!$('ul.month-select').length) layoutChanged('京瓷巨蛋大阪', '找不到月份切換')
  const boxes = $('section.event-box')
  const wanted = requestedMonth(pageUrl, 'yearId', 'monthId')
  if (wanted) {
    // 這頁是哪個月：月份切換中間的「2026年／12月」；官網忽略參數回了別月 → 丟錯
    const now = $('ul.month-select li.now').first()
    const y = Number(/(20\d{2})年/.exec(now.find('.year').text())?.[1]), m = Number(/(\d{1,2})月/.exec(now.find('.month').text())?.[1])
    if (!(y >= 2000 && m >= 1 && m <= 12)) layoutChanged('京瓷巨蛋大阪', '找不到目前的月份')
    if (`${y}-${pad2(m)}` !== wanted) layoutChanged('京瓷巨蛋大阪', `要 ${wanted} 卻回了 ${y}-${pad2(m)}`)
  }
  const ids = fragmentIds()
  const entries: CalendarEntry[] = []
  boxes.each((_, box) => {
    const d = /^event(20\d{2})-(\d{2})-(\d{2})$/.exec($(box).attr('id') ?? '')
    const dateStart = d ? dateKey(d[1], d[2], d[3]) : null
    const top = $(box).children('.top').first()
    const title = clean(top.find('h2').first().text())
    const performer = clean(top.find('h1').first().text()) || undefined
    const category = clean(top.children('span').first().text())
    // 「開始時間：18:30～」；一天多場（10:00～、14:00～）不填
    const dateText = $(box).find('li.date p').eq(1).text()
    const startLine = /開始時間[：:]([^\n<]*)/.exec(dateText)?.[1] ?? ''
    const starts = Array.from(startLine.matchAll(/(\d{1,2}:\d{2})/g), (m) => clock(m[1]))
    const showTime = starts.length === 1 ? starts[0] : undefined
    if (!dateStart || !title || (wanted && !dateStart.startsWith(wanted))) return
    const detailId = ids(`event${dateStart}`)
    // 連結：京瓷巨蛋大阪這個月的行程頁＋當天的錨點（官網本身就有 id="eventYYYY-MM-DD"）
    const monthPage = sameSiteUrl(kyoceraPageUrl(config, Number(d![1]), Number(d![2])), config, /^\/schedule\/$/)!
    entries.push(jpEntry({ detailId, sourceUrl: `${monthPage}#${detailId}`, pageUrl, title, category, dateStart, performer, showTime }))
  })
  if (boxes.length && !entries.length) layoutChanged('京瓷巨蛋大阪', `有 ${boxes.length} 筆卻一筆都解析不出來`)
  return { fetched: boxes.length, entries }
}

// ── LaLa arena TOKYO-BAY：https://lalaarenatokyo-bay.com/event/（一頁含往後各月） ─────────────
export function parseLalaArenaList(html: string, pageUrl: string, config: VenueCalendarConfig) {
  const $ = cheerio.load(html)
  // 月份分頁籤（年／月）各自對到一個卡片容器（data-target="cardsN" ↔ div#cardsN.p-cards）。
  // 卡片只寫「月.日」，年份取自它所在容器對應的頁籤（不靠卡片順序推）。
  const tabMonth = new Map<string, { year: number; month: number }>()
  $('.p-tabarea__tab').each((_, tab) => {
    const year = Number(clean($(tab).find('.c-tab__year').text()))
    const month = Number(clean($(tab).find('.c-tab__month').text()))
    const target = $(tab).attr('data-target')
    if (target && year >= 2000 && month >= 1 && month <= 12) tabMonth.set(target, { year, month })
  })
  if (!tabMonth.size) layoutChanged('LaLa arena TOKYO-BAY', '找不到月份分頁籤')
  const boxes = $('.p-event__box')
  const entries: CalendarEntry[] = []
  boxes.each((_, box) => {
    const md = /^(\d{1,2})\.(\d{1,2})/.exec(clean($(box).find('.p-eventbox__date').first().text()))
    const tab = tabMonth.get($(box).closest('.p-cards').attr('id') ?? '')
    // 卡片的月份必須和所在頁籤相同，否則不猜
    const dateStart = md && tab && Number(md[1]) === tab.month ? dateKey(tab.year, tab.month, md[2]) : null
    const sourceUrl = sameSiteUrl($(box).find('a.p-eventbox__link').attr('href'), config, /^\/event\/\d+\/?$/)
    const detailId = sourceUrl ? new URL(sourceUrl).pathname.match(/\/event\/(\d+)\/?$/)?.[1] : undefined
    const title = clean($(box).find('.p-eventbox__title').first().text())
    const performer = clean($(box).find('.p-eventbox__artist').first().text()) || undefined
    const category = clean($(box).find('.c-category__link').first().text()).toUpperCase()
    const showTime = jpShowTime(clean($(box).find('.p-detail').first().find('.p-detail__text').text()))
    if (!dateStart || !sourceUrl || !detailId || !title) return
    entries.push(jpEntry({ detailId, sourceUrl, pageUrl, title, category, dateStart, performer, showTime }))
  })
  if (boxes.length && !entries.length) layoutChanged('LaLa arena TOKYO-BAY', `有 ${boxes.length} 筆卻一筆都解析不出來`)
  return { fetched: boxes.length, entries }
}

/** 每月一頁的館往後看幾個月（巨蛋巡演多半半年前公布）。 */
const JP_MONTHS_AHEAD = 6
/** 日本館列表頁之間等 1 秒。 */
const JP_LIST_DELAY_MS = 1000

export const JP_VENUE_PARSERS = {
  'tokyo-dome': {
    listPageUrls: (config, today) => monthsFrom(today, JP_MONTHS_AHEAD).map(([y, m]) => tokyoDomePageUrl(config, y, m)),
    listPageDelayMs: JP_LIST_DELAY_MS,
    parseList: parseTokyoDomeList,
    fromListEntry: listEntryCandidate,
  },
  'k-arena': {
    listPageUrls: (config, today) => monthsFrom(today, JP_MONTHS_AHEAD).map(([y, m]) => kArenaPageUrl(config, y, m)),
    listPageDelayMs: JP_LIST_DELAY_MS,
    parseList: parseKArenaList,
    fromListEntry: listEntryCandidate,
  },
  'kyocera-dome': {
    listPageUrls: (config, today) => monthsFrom(today, JP_MONTHS_AHEAD).map(([y, m]) => kyoceraPageUrl(config, y, m)),
    listPageDelayMs: JP_LIST_DELAY_MS,
    parseList: parseKyoceraDomeList,
    fromListEntry: listEntryCandidate,
  },
  'lala-arena': {
    listPageUrls: (config) => [config.listUrl],
    parseList: parseLalaArenaList,
    fromListEntry: listEntryCandidate,
  },
} satisfies Record<'tokyo-dome' | 'k-arena' | 'kyocera-dome' | 'lala-arena', VenueCalendarParser>
