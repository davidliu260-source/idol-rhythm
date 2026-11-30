/**
 * 亞洲場次共用基礎：場館官方行事曆的「每館設定」。
 *
 * crawler_sources 那一列仍是 parser_type = 'venue_calendar'，用 config.venueKey 指到這裡的一筆設定；
 * 之後新增場館只要：在這裡加一筆設定＋在 venueCalendar.ts 加一個 parser，並由 Dave 另外加 crawler_sources 列。
 * 高雄巨蛋的 source_key／venueKey／網址都沿用既有資料庫列（migration 067），不改名。
 */
import type { RegionCode } from '../regions'
import { REGION_TIME_ZONES } from '../timeZones'

/** 每種網站版型一個 parser；目前只有高雄巨蛋。 */
export type VenueCalendarParserId = 'kaoarena'

export interface VenueCalendarConfig {
  /** crawler_sources.config.venueKey */
  venueKey: string
  /** crawler_sources.source_key（只做核對與文件用；實際以資料庫列為準） */
  sourceKey: string
  /** crawler_sources.source_url 必須完全相同，才會執行 */
  listUrl: string
  parserId: VenueCalendarParserId
  venue: { zh: string; en: string; ja?: string }
  /** 繁中城市正規名 */
  cityZh: string
  /** 時區由國家代碼決定（src/lib/timeZones.ts），不另外填 */
  countryCode: RegionCode
  address: string
  /** 判斷「既有活動是不是同一個場館」用的子字串（正規化後比對） */
  locationHints: readonly string[]
  /** 列表頁分類只收這些（空陣列＝不篩） */
  categories: readonly string[]
}

export const KAOARENA_VENUE_CALENDAR: VenueCalendarConfig = {
  venueKey: 'kaoarena',
  sourceKey: 'kaoarena-venue-calendar',
  listUrl: 'https://www.kaoarena.com.tw/Home/CalendarList',
  parserId: 'kaoarena',
  venue: { zh: '高雄巨蛋', en: 'Kaohsiung Arena' },
  cityZh: '高雄',
  countryCode: 'TW',
  address: '高雄市左營區博愛二路757號',
  locationHints: ['高雄巨蛋', 'kaohsiungarena', '博愛二路757號', '博愛2路757號'],
  categories: ['藝文表演', '演唱會'],
}

export const VENUE_CALENDARS: Readonly<Record<string, VenueCalendarConfig>> = {
  [KAOARENA_VENUE_CALENDAR.venueKey]: KAOARENA_VENUE_CALENDAR,
}

export function venueCalendarConfig(venueKey: unknown): VenueCalendarConfig | null {
  return typeof venueKey === 'string' && Object.prototype.hasOwnProperty.call(VENUE_CALENDARS, venueKey)
    ? VENUE_CALENDARS[venueKey]
    : null
}

/** 場館當地的 UTC 位移（例：+08:00）。 */
export function venueUtcOffset(config: VenueCalendarConfig): string {
  return REGION_TIME_ZONES[config.countryCode].utcOffset
}

/** 場館當地的 IANA 時區（用來算當地「今天」）。 */
export function venueTimeZone(config: VenueCalendarConfig): string {
  return REGION_TIME_ZONES[config.countryCode].timeZone
}
