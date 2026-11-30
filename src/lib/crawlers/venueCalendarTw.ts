/**
 * 亞洲場次 PR 2：台灣四館的場館行事曆 parser（北流、Zepp New Taipei、高流、臺北小巨蛋）。
 *
 * 四館都「只讀列表頁」：只收標題、日期（列表有寫才收開演時間）、場館、來源連結。
 * 不抓詳情頁、不收圖片、簡介或內文，也不呼叫任何站內 API。
 * 高流的活動列表是官網在初始 HTML 裡直接輸出的資料（var items=…），只讀這份 HTML，不另外打它的 ajax／API。
 */
import * as cheerio from 'cheerio'
import { toDateKey } from '../taipeiDate'
import { localDateTimeToIso } from '../timeZones'
import { toDetectedLocation } from './candidateLocation'
import { computeContentHash } from './contentHash'
import type { CrawlerSourceRow } from './crawlerSource'
import { computeSourceHash } from './sourceHash'
import type { CalendarEntry, VenueCalendarParser } from './venueCalendar'
import { venueUtcOffset, type VenueCalendarConfig } from './venueCalendarConfig'

const clean = (text: string) => text.replace(/\s+/g, ' ').trim()
const pad2 = (n: number | string) => String(n).padStart(2, '0')
const dateKey = (year: number | string, month: number | string, day: number | string) =>
  toDateKey(`${year}-${pad2(month)}-${pad2(day)}`)
const decode = (text: string) => clean(cheerio.load(`<p>${text}</p>`)('p').text())

/** HH:mm（24 小時）；無效回 undefined。 */
function clock(text: string | undefined): string | undefined {
  const m = /^\s*([01]?\d|2[0-3]):([0-5]\d)\s*$/.exec(text ?? '')
  return m ? `${pad2(m[1])}:${m[2]}` : undefined
}

/** 連結必須與列表頁同一個網站（https、同主機），避免把外站連結當成來源。 */
function sameSiteUrl(href: string | undefined, config: VenueCalendarConfig): string | null {
  if (!href) return null
  try {
    const url = new URL(href, config.listUrl)
    return url.protocol === 'https:' && url.host === new URL(config.listUrl).host ? url.href : null
  } catch {
    return null
  }
}

function entry(fields: Omit<CalendarEntry, 'dateEnd'> & { dateEnd?: string }): CalendarEntry {
  return { ...fields, dateEnd: fields.dateEnd ?? fields.dateStart }
}

// ── 北流：https://www.tmc.taipei/tw/blog/show（卡片：分類、標題、日期、廳別） ─────────────
function tmcPageUrl(config: VenueCalendarConfig, page: number) {
  if (page === 1) return config.listUrl
  // 與官網分頁連結相同的 filter（base64 JSON）
  const filter = JSON.stringify({ pages: page, category: '', year: '', month: '', keyword: '', direction: 'latest' })
  return `${config.listUrl}?filter=${Buffer.from(filter).toString('base64')}`
}

function tmcDates(text: string) {
  const keys = Array.from(text.matchAll(/(20\d{2})\.(\d{1,2})\.(\d{1,2})/g)).map(([, y, m, d]) => dateKey(y, m, d))
  const [dateStart, dateEnd = dateStart] = keys
  return dateStart && dateEnd && dateEnd >= dateStart ? { dateStart, dateEnd } : null
}

export function parseTmcList(html: string, pageUrl: string, config: VenueCalendarConfig) {
  const $ = cheerio.load(html)
  const entries: CalendarEntry[] = []
  const cards = $('a.c-card-clip-wrap')
  cards.each((_, card) => {
    const sourceUrl = sameSiteUrl($(card).attr('href'), config)
    const slug = sourceUrl ? new URL(sourceUrl).pathname.match(/^\/tw\/blog\/show\/([^/]+)\/?$/)?.[1] : undefined
    const title = clean($(card).find('.c-card-clip__title').first().text())
    const category = clean($(card).find('.c-tag').first().text())
    const dates = tmcDates($(card).find('.c-card-clip__info .date').first().text())
    const hall = clean($(card).find('.c-card-clip__info .location').first().text()) || undefined
    if (!sourceUrl || !slug || !title || !dates) return
    entries.push(entry({ detailId: decodeURIComponent(slug), sourceUrl, pageUrl, title, category, ...dates, hall }))
  })
  return { fetched: cards.length, entries }
}

// ── Zepp New Taipei：https://www.zepp.co.jp/hall/newtaipei/schedule/?_y=&_m=（每月一頁） ─────
function zeppPageUrl(config: VenueCalendarConfig, year: number, month: number) {
  return `${config.listUrl}?_y=${year}&_m=${month}`
}

const CANCELLED = /^[（(【\[]\s*(?:取消|中止|延期|cancel(?:led)?|postponed)\s*[）)】\]]/i

export function parseZeppList(html: string, pageUrl: string, config: VenueCalendarConfig) {
  const $ = cheerio.load(html)
  const entries: CalendarEntry[] = []
  // 月行程頁的卡片（每張一場）
  const cards = $('.sch-contentWrap a.sch-content[href]')
  cards.each((_, card) => {
    const sourceUrl = sameSiteUrl($(card).attr('href'), config)
    const rid = sourceUrl ? new URL(sourceUrl).searchParams.get('rid') : null
    const year = clean($(card).find('.sch-content-date__year').first().text())
    const md = /^(\d{1,2})\.(\d{1,2})$/.exec(clean($(card).find('.sch-content-date__month').first().text()))
    const dateStart = md && /^20\d{2}$/.test(year) ? dateKey(year, md[1], md[2]) : null
    const performer = clean($(card).find('.sch-content-text__performer').first().text())
    const title = clean($(card).find('.sch-content-text__ttl').first().text()) || performer
    const showTime = clock($(card).find('.sch-content-text-date__start').first().text())
    if (!sourceUrl || !rid || !/^\d+$/.test(rid) || !dateStart || !title) return
    const category = CANCELLED.test(performer) || CANCELLED.test(title) ? 'cancelled' : 'live'
    entries.push(entry({ detailId: rid, sourceUrl, pageUrl, title, category, dateStart, performer: performer || undefined, showTime }))
  })
  return { fetched: cards.length, entries }
}

// ── 高流：https://kpmc.com.tw/program/（初始 HTML 內的 var items={…}） ─────────────────────
const KPMC_CATEGORIES: Record<number, string> = { 134: '表演', 136: '展覽', 140: '課程', 142: '其他', 401: '市集' }

function kpmcItems(html: string): unknown[] {
  const marker = 'var items='
  const start = html.indexOf(marker)
  if (start < 0) throw new Error('高流列表頁找不到活動資料（var items）')
  const rest = html.slice(start + marker.length)
  // 只解析 JSON 字面值（不執行任何程式碼）
  let depth = 0, inString = false, escaped = false, end = -1
  for (let i = 0; i < rest.length; i++) {
    const ch = rest[i]
    if (inString) {
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === '"') inString = false
    } else if (ch === '"') inString = true
    else if (ch === '{' || ch === '[') depth++
    else if (ch === '}' || ch === ']') {
      depth--
      if (depth === 0) { end = i + 1; break }
    }
  }
  if (end < 0) throw new Error('高流列表頁活動資料不完整')
  const data: unknown = JSON.parse(rest.slice(0, end))
  if (!data || typeof data !== 'object') return []
  return Object.values(data as Record<string, unknown>).flatMap((v) => Array.isArray(v) ? v : [])
}

export function parseKpmcList(html: string, pageUrl: string, config: VenueCalendarConfig) {
  const items = kpmcItems(html)
  const entries: CalendarEntry[] = []
  for (const raw of items) {
    if (!raw || typeof raw !== 'object') continue
    const item = raw as Record<string, unknown>
    const str = (v: unknown) => typeof v === 'string' ? v : typeof v === 'number' ? String(v) : ''
    const id = str(item.id)
    const sourceUrl = sameSiteUrl(str(item.link), config)
    const dt = /^(\d{1,2})\.(\d{1,2})\s*(?:\([^)]*\))?\s*(\d{1,2}:\d{2})?/.exec(str(item.date_time).trim())
    const year = str(item.year)
    const dateStart = dt && /^20\d{2}$/.test(year) ? dateKey(year, dt[1], dt[2]) : null
    const title = decode(str(item.desc))
    const performer = decode(str(item.performer)) || undefined
    const state = str(item.state).toLowerCase()
    const category = /cancel|postpone|取消|延期/.test(state) ? 'cancelled'
      : KPMC_CATEGORIES[Number(item.show_category)] ?? `category:${str(item.show_category)}`
    if (!/^\d+$/.test(id) || !sourceUrl || !dateStart || !title) continue
    entries.push(entry({
      detailId: id, sourceUrl, pageUrl, title, category, dateStart, performer,
      showTime: clock(dt?.[3]), hall: decode(str(item.location)) || undefined,
    }))
  }
  return { fetched: items.length, entries }
}

// ── 臺北小巨蛋：已公開(售票/派票)活動 News_Photo.aspx（標題內含日期） ──────────────────────
/** 「2026/12/12、12/13、12/15《標題》」→ 日期清單與標題；看不懂的格式回 null（不猜）。 */
export function parseArenaTitle(text: string) {
  const m = /^\s*(20\d{2})\/(\d{1,2})\/(\d{1,2})((?:\s*[、,，~～\-–]\s*(?:20\d{2}\/)?\d{1,2}\/\d{1,2})*)\s*(.+?)\s*$/.exec(text)
  if (!m) return null
  let year = Number(m[1])
  const first = dateKey(year, m[2], m[3])
  if (!first) return null
  const dates = [first]
  let prevMonth = Number(m[2])
  for (const [, y, mo, d] of m[4].matchAll(/(?:(20\d{2})\/)?(\d{1,2})\/(\d{1,2})/g)) {
    if (y) year = Number(y)
    else if (Number(mo) < prevMonth) year++
    prevMonth = Number(mo)
    const key = dateKey(year, mo, d)
    if (!key) return null
    dates.push(key)
  }
  const sorted = Array.from(new Set(dates)).sort()
  const title = clean(m[5].replace(/^《\s*/, '').replace(/\s*》$/, ''))
  if (!title || sorted.join() !== Array.from(new Set(dates)).join()) return null
  return { dates: sorted, title }
}

export function parseTaipeiArenaList(html: string, pageUrl: string, config: VenueCalendarConfig) {
  const $ = cheerio.load(html)
  const entries: CalendarEntry[] = []
  const links = $('a[href*="News_Content.aspx"]').filter((_, el) => /^20\d{2}\//.test(($(el).attr('title') ?? '').trim()))
  links.each((_, link) => {
    const sourceUrl = sameSiteUrl($(link).attr('href'), config)
    const s = sourceUrl ? new URL(sourceUrl).searchParams.get('s') : null
    const parsed = parseArenaTitle($(link).attr('title') ?? '')
    if (!sourceUrl || !s || !/^[0-9A-F]+$/i.test(s) || !parsed) return
    const { dates, title } = parsed
    entries.push(entry({
      detailId: s, sourceUrl, pageUrl, title, category: '已公開活動',
      dateStart: dates[0], dateEnd: dates[dates.length - 1],
      dateLabel: dates.length > 1 ? dates.map((d) => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`).join('、') : undefined,
    }))
  })
  return { fetched: links.length, entries }
}

// ── 共用：列表那一筆 → event_candidates ─────────────────────────────────────────────
export function listEntryCandidate(
  item: CalendarEntry,
  idolId: string,
  source: Pick<CrawlerSourceRow, 'id' | 'source_key' | 'name' | 'parser_type'>,
  config: VenueCalendarConfig,
) {
  const { address } = config
  const venue = config.venue.zh
  const location = toDetectedLocation({ city: config.cityZh, venueName: venue, address })
  const raw_data = {
    source: 'venue-calendar',
    venue_key: config.venueKey,
    crawler_source_id: source.id,
    source_key: source.source_key,
    parser_type: source.parser_type,
    parser_version: 1,
    detail_id: item.detailId,
    page_url: item.pageUrl,
    category: item.category,
    date_start: item.dateStart,
    date_end: item.dateEnd,
    date_label: item.dateLabel,
    show_time: item.showTime,
    // 只在有開演時間時附上帶位移的時間，方便核對時區
    starts_at: item.showTime ? localDateTimeToIso(item.dateStart, item.showTime, venueUtcOffset(config)) : undefined,
    hall: item.hall,
    performer: item.performer,
    country_code: config.countryCode,
  }
  const raw_content = [
    `Dates: ${item.dateStart} ~ ${item.dateEnd}`,
    item.dateLabel ? `Date label: ${item.dateLabel}` : '',
    item.showTime ? `Time: ${item.showTime}` : '',
    `Category: ${item.category}`,
    `Venue: ${venue}${item.hall ? ` ${item.hall}` : ''}`,
    `City: ${config.cityZh}`,
    `Address: ${address}`,
    `Title: ${item.title}`,
    `Link: ${item.sourceUrl}`,
  ].filter(Boolean).join('\n')
  return {
    ...location,
    raw_title: item.title,
    raw_content,
    raw_data,
    detected_idol_id: idolId,
    detected_date: item.dateStart,
    detected_start_date: item.dateStart,
    detected_end_date: item.dateEnd !== item.dateStart ? item.dateEnd : null,
    detected_date_label: item.dateLabel ?? null,
    detected_event_type: 'concert' as const,
    source_url: item.sourceUrl,
    source_name: source.name,
    source_type: 'official_website' as const,
    source_hash: computeSourceHash({ sourceUrl: item.sourceUrl })!,
    content_hash: computeContentHash({
      rawTitle: item.title, rawContent: raw_content, detectedDate: item.dateStart,
      detectedEventType: 'concert', detectedIdolId: idolId, sourceUrl: item.sourceUrl,
      sourceName: source.name, sourceType: 'official_website',
    }),
  }
}

/** 往後看幾個月（Zepp 一個月一頁）。 */
const ZEPP_MONTHS_AHEAD = 4
/** 北流分頁數上限（一頁 12 張卡片；今天共 13 張） */
const TMC_MAX_PAGES = 3

export const TW_VENUE_PARSERS = {
  tmc: {
    listPageUrls: (config) => Array.from({ length: TMC_MAX_PAGES }, (_, i) => tmcPageUrl(config, i + 1)),
    listPageDelayMs: 500,
    parseList: parseTmcList,
    fromListEntry: listEntryCandidate,
  },
  zepp: {
    listPageUrls: (config, today) => {
      const [y, m] = today.split('-').map(Number)
      return Array.from({ length: ZEPP_MONTHS_AHEAD }, (_, i) => {
        const month = (m - 1 + i) % 12 + 1
        return zeppPageUrl(config, y + Math.floor((m - 1 + i) / 12), month)
      })
    },
    listPageDelayMs: 500,
    parseList: parseZeppList,
    fromListEntry: listEntryCandidate,
  },
  kpmc: {
    listPageUrls: (config) => [config.listUrl],
    parseList: parseKpmcList,
    fromListEntry: listEntryCandidate,
  },
  'taipei-arena': {
    listPageUrls: (config) => [config.listUrl],
    parseList: parseTaipeiArenaList,
    fromListEntry: listEntryCandidate,
  },
} satisfies Record<'tmc' | 'zepp' | 'kpmc' | 'taipei-arena', VenueCalendarParser>
