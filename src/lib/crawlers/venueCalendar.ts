/**
 * 場館官方行事曆（parser_type = 'venue_calendar'）。
 * 每館的名稱、城市、國家、時區、網址在 venueCalendarConfig.ts；這裡放各網站版型的 parser。
 * 目前只有高雄巨蛋（parserId 'kaoarena'）；新增場館時加一個 parser 並登記到 VENUE_CALENDAR_PARSERS。
 */
import * as cheerio from 'cheerio'
import { toDateKey } from '../taipeiDate'
import { localDateTimeToIso } from '../timeZones'
import { toDetectedLocation } from './candidateLocation'
import { computeContentHash } from './contentHash'
import type { CrawlerSourceRow } from './crawlerSource'
import { buildIdolMatchIndex, matchIdolFromTitle, normalizeName, type IdolForMatching } from './idolMatcher'
import { computeSourceHash } from './sourceHash'
import { listEntryCandidate, TW_VENUE_PARSERS } from './venueCalendarTw'
import { JP_VENUE_PARSERS } from './venueCalendarJp'
import {
  KAOARENA_VENUE_CALENDAR, venueUtcOffset, type VenueCalendarConfig, type VenueCalendarParserId,
} from './venueCalendarConfig'

export const KAOARENA_LIST_URL = KAOARENA_VENUE_CALENDAR.listUrl
export const KAOARENA_SOURCE_KEY = KAOARENA_VENUE_CALENDAR.sourceKey

export interface CalendarEntry {
  detailId: string
  sourceUrl: string
  pageUrl: string
  title: string
  category: string
  dateStart: string
  dateEnd: string
  /** 以下只有「只讀列表」的場館會填（高雄巨蛋不填，存檔內容維持不變） */
  /** 表演者欄（比對藝人時，標題對不到才用） */
  performer?: string
  /** 場館當地開演時間 HH:mm */
  showTime?: string
  /** 廳別（例：表演廳、海音館） */
  hall?: string
  /** 非連續多日的日期說明（例：12/12、12/13、12/15） */
  dateLabel?: string
}

const clean = (text: string) => text.replace(/\s+/g, ' ').trim()
const dateKey = (year: string, month: string, day: string) =>
  toDateKey(`${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`)

function dateRange(text: string) {
  const keys = Array.from(text.matchAll(/(20\d{2})\/(\d{1,2})\/(\d{1,2})/g))
    .map(([, y, m, d]) => dateKey(y, m, d))
  const [dateStart, dateEnd = dateStart] = keys
  return dateStart && dateEnd && dateEnd >= dateStart ? { dateStart, dateEnd } : null
}

export function parseVenueCalendarList(html: string, pageUrl: string, config: VenueCalendarConfig = KAOARENA_VENUE_CALENDAR) {
  const $ = cheerio.load(html)
  const entries: CalendarEntry[] = []
  const cards = $('main section.activity a[href^="/Home/CalendarDetail?"]')
  cards.each((_, card) => {
    const link = new URL($(card).attr('href')!, config.listUrl)
    const detailId = link.searchParams.get('id')
    const title = $(card).find('.card-title').text().trim()
    const category = clean($(card).find('.category').text())
    const dates = dateRange($(card).find('.card-text').text())
    if (!detailId || !/^\d+$/.test(detailId) || !title || !dates) return
    const sourceUrl = new URL(`/Home/CalendarDetail?id=${detailId}`, config.listUrl).href
    entries.push({ detailId, sourceUrl, pageUrl, title, category, ...dates })
  })
  return { fetched: cards.length, entries }
}

export interface VenueIdol extends IdolForMatching {
  slug: string
}

const superJuniorAliases = [
  'Super Junior-D&E', 'Super Junior D&E', 'Super Junior-K.R.Y.', 'Super Junior K.R.Y.',
  'Super Junior-M', 'Super Junior M', 'Super Junior-L.S.S.', 'Super Junior-Happy',
  'Super Junior-T', 'Yesung', '藝聲', '예성', 'Ryeowook', '厲旭', '려욱',
  'Kyuhyun', '圭賢', '규현', 'Sungmin', '晟敏', '成敏', '성민',
  'Leeteuk', '利特', 'Heechul', '希澈', 'Shindong', '神童', 'Eunhyuk', '銀赫',
  'Donghae', '東海', 'Siwon', '始源', 'Kangin', '強仁', 'Kibum', '起範',
]

/** today 要用場館當地日期（todayInTimeZone(venueTimeZone(config))）；categories 空陣列＝不篩分類。 */
export function selectVenueEntries(
  entries: CalendarEntry[], idols: VenueIdol[], today: string,
  categories: readonly string[] = KAOARENA_VENUE_CALENDAR.categories,
) {
  // Prefer the unit's own roster row over aliases on the parent NCT row.
  const unitNames = new Set(idols.filter((idol) => idol.slug.startsWith('nct-'))
    .flatMap((idol) => [idol.name, ...(idol.alt_names ?? [])]).map(normalizeName))
  const index = buildIdolMatchIndex(idols.map((idol) => idol.slug === 'nct' ? {
    ...idol,
    alt_names: (idol.alt_names ?? []).filter((alias) => !unitNames.has(normalizeName(alias))),
  } : idol))
  const superJunior = idols.find((idol) => idol.slug === 'super-junior')
  const aliases = buildIdolMatchIndex(superJunior ? [{
    ...superJunior, alt_names: superJuniorAliases,
  }] : [])
  const eligible: { entry: CalendarEntry; idol: IdolForMatching }[] = []
  const counts = { matched: 0, skipped_past: 0, skipped_unmatched: 0, skipped_category: 0 }
  for (const entry of Array.from(new Map(entries.map((entry) => [entry.detailId, entry])).values())) {
    const title = entry.title.replace(
      /^(?:20\d{2}\b[\s:：–—-]*|\[[^\]]+\]\s*|\([^)]*\)\s*|【[^】]+】\s*|（[^）]+）\s*)+/,
      '',
    )
    const match = matchIdolFromTitle(title, aliases) ?? matchIdolFromTitle(title, index) ??
      matchIdolFromTitle(entry.title, aliases) ?? matchIdolFromTitle(entry.title, index) ??
      (entry.performer ? matchIdolFromTitle(entry.performer, aliases) ?? matchIdolFromTitle(entry.performer, index) : null)
    if (match) counts.matched++
    if (entry.dateStart < today) counts.skipped_past++
    else if (!match) counts.skipped_unmatched++
    else if (categories.length && !categories.includes(entry.category)) counts.skipped_category++
    else eligible.push({ entry, idol: match.idol })
  }
  return { ...counts, eligible }
}

function clockTime(text: string) {
  const match = /^(\d{1,2})(?::(\d{2}))?(?::(\d{2}))?\s*(AM|PM)?$/i.exec(text.trim())
  if (!match) return null
  const [, hours, minutes = '00', seconds = '00', period] = match
  let hour = Number(hours)
  if (hour > 23 || Number(minutes) > 59 || Number(seconds) > 59) return null
  if (period) {
    if (hour < 1 || hour > 12) return null
    hour = hour % 12 + (period.toUpperCase() === 'PM' ? 12 : 0)
  }
  return `${String(hour).padStart(2, '0')}:${minutes}:${seconds}`
}

/** 開賣時間是場館當地鐘點，依場館所在國家的 UTC 位移換成絕對時間（高雄巨蛋 +08:00）。 */
function parseSaleLine(line: string, utcOffset: string) {
  const match = /^(.*?)[:：]\s*(20\d{2})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日\s*(?:[（(][^）)]*[）)])?\s*(.+)$/.exec(line)
  if (!match) return null
  const [, label, year, month, day, timeRange] = match
  const date = dateKey(year, month, day)
  const [first, last, extra] = timeRange.split(/\s*[-–—~～]\s*/)
  const starts = clockTime(first)
  const ends = last ? clockTime(last) : null
  if (!label.trim() || !date || !starts || extra || (last && (!ends || ends < starts))) return null
  return {
    label: label.trim(),
    starts_at: localDateTimeToIso(date, starts, utcOffset),
    ends_at: ends ? localDateTimeToIso(date, ends, utcOffset) : null,
  }
}

export function venueCandidateFromDetail(
  html: string,
  entry: CalendarEntry,
  idolId: string,
  source: Pick<CrawlerSourceRow, 'id' | 'source_key' | 'name' | 'parser_type'>,
  config: VenueCalendarConfig = KAOARENA_VENUE_CALENDAR,
) {
  const { address } = config
  const venue = config.venue.zh
  const utcOffset = venueUtcOffset(config)
  const $ = cheerio.load(html)
  const detail = $('main.calendar_detail')
  const title = detail.find('h1').first().text().trim()
  const dates = dateRange(detail.find('.activity_date span').first().text())
  if (!title || !dates) throw new Error(`無法解析活動詳情：${entry.sourceUrl}`)

  const content = detail.find('.activity_content')
  content.find('br').replaceWith('\n')
  const lines = content.children().toArray().flatMap((el) => $(el).text().split('\n'))
    .map(clean).filter(Boolean)
  const field = (label: string) => {
    const pattern = new RegExp(`^(?:🫧\\s*)?(?:${label})\\s*[｜|：:]\\s*`)
    const line = lines.find((line) => pattern.test(line))
    return line?.replace(pattern, '') || undefined
  }
  const saleIndex = lines.findIndex((line) => /開賣時間\s*[｜|：:]/.test(line))
  const nextField = lines.findIndex((line, i) => i > saleIndex &&
    /^(?:🫧\s*|(?:票價|主辦單位|購票網站|活動地點|活動時間)\s*[｜|：:])/.test(line))
  const saleLines = saleIndex < 0 ? [] : [
    field('開賣時間') ?? '',
    ...lines.slice(saleIndex + 1, nextField < 0 ? undefined : nextField),
  ].filter(Boolean)
  const sales = saleLines.map((line) => parseSaleLine(line, utcOffset))
  const venueText = field('活動地點')
  const specificVenue = venueText?.replace(new RegExp(`\\s*${escapeRegExp(config.venue.en)}\\b`, 'i'), '')
    .replace(/[（(][^）)]*[）)]\s*$/, '').trim()
  const ticketHref = content.find('a[href^="https://"], a[href^="http://"]').toArray()
    .find((el) => /購票網站|購票連結/.test($(el).parent().text()))
  const showText = field('活動時間|開演時間')
  const showClock = showText?.match(/\b\d{1,2}(?::\d{2})?\s*(?:AM|PM)\b|\b\d{1,2}:\d{2}\b/i)?.[0]
  const showTime = showClock ? clockTime(showClock)?.slice(0, 5) : undefined

  const raw_data = {
    source: 'venue-calendar',
    venue_key: config.venueKey,
    crawler_source_id: source.id,
    source_key: source.source_key,
    parser_type: source.parser_type,
    parser_version: 1,
    detail_id: entry.detailId,
    page_url: entry.pageUrl,
    category: entry.category,
    date_start: dates.dateStart,
    date_end: dates.dateEnd,
    show_time: showTime,
    on_sale: saleLines.length > 0 && sales.every(Boolean) ? sales : undefined,
    on_sale_text: sales.some((sale) => !sale) ? saleLines.join('\n') : undefined,
    ticket_url: ticketHref ? $(ticketHref).attr('href') : undefined,
    organizer: field('主辦單位'),
    price_text: field('票價'),
  }
  const location = toDetectedLocation({ city: config.cityZh, venueName: specificVenue || venue, address })
  const raw_content = [
    `Dates: ${dates.dateStart} ~ ${dates.dateEnd}`,
    `Category: ${entry.category}`,
    `Venue: ${location.detected_venue_name}`,
    `Address: ${address}`,
    ...lines,
    raw_data.ticket_url ? `Ticket URL: ${raw_data.ticket_url}` : '',
  ].filter(Boolean).join('\n')
  return {
    ...location,
    raw_title: title,
    raw_content,
    raw_data,
    detected_idol_id: idolId,
    detected_date: dates.dateStart,
    detected_event_type: 'concert' as const,
    source_url: entry.sourceUrl,
    source_name: source.name,
    source_type: 'official_website' as const,
    source_hash: computeSourceHash({ sourceUrl: entry.sourceUrl })!,
    content_hash: computeContentHash({
      rawTitle: title, rawContent: raw_content, detectedDate: dates.dateStart,
      detectedEventType: 'concert', detectedIdolId: idolId, sourceUrl: entry.sourceUrl,
      sourceName: source.name, sourceType: 'official_website',
    }),
  }
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** 既有活動的場館／地址欄是否指向這個場館（正規化後含任一 locationHints）。 */
export function isVenueLocation(config: VenueCalendarConfig, ...values: (string | null)[]) {
  const hints = config.locationHints.map((hint) => hint.normalize('NFKC').toLowerCase().replace(/\s+/g, ''))
  return values.some((value) => {
    const normalized = (value ?? '').normalize('NFKC').toLowerCase().replace(/\s+/g, '')
    return hints.some((hint) => normalized.includes(hint))
  })
}

export function isKaoarenaLocation(...values: (string | null)[]) {
  return isVenueLocation(KAOARENA_VENUE_CALENDAR, ...values)
}

type VenueSource = Pick<CrawlerSourceRow, 'id' | 'source_key' | 'name' | 'parser_type'>
export type VenueCandidate = ReturnType<typeof venueCandidateFromDetail> | ReturnType<typeof listEntryCandidate>

/**
 * 每種網站版型一個 parser；runVenueCalendarFetcher 依 config.parserId 取用。
 * 有 parseDetail → 逐筆抓詳情頁（高雄巨蛋）；否則用 fromListEntry，只讀列表、不抓詳情頁。
 */
export interface VenueCalendarParser {
  /** 這次要抓的列表頁（today 為場館當地日期） */
  listPageUrls(config: VenueCalendarConfig, today: string): string[]
  /** 列表頁之間的間隔（毫秒）；不填＝不等（高雄巨蛋維持改版前行為） */
  listPageDelayMs?: number
  parseList(html: string, pageUrl: string, config: VenueCalendarConfig): { fetched: number; entries: CalendarEntry[] }
  parseDetail?(html: string, entry: CalendarEntry, idolId: string, source: VenueSource, config: VenueCalendarConfig): VenueCandidate
  fromListEntry?(entry: CalendarEntry, idolId: string, source: VenueSource, config: VenueCalendarConfig): VenueCandidate
}

export const VENUE_CALENDAR_PARSERS: Readonly<Record<VenueCalendarParserId, VenueCalendarParser>> = {
  ...TW_VENUE_PARSERS,
  ...JP_VENUE_PARSERS,
  kaoarena: {
    // 今年與明年兩頁（與改版前相同）。
    listPageUrls: (config, today) => {
      const year = Number(today.slice(0, 4))
      return [year, year + 1].map((calendarYear) => `${config.listUrl}?year=${calendarYear}`)
    },
    parseList: parseVenueCalendarList,
    parseDetail: venueCandidateFromDetail,
  },
}
