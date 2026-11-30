/**
 * 亞洲場次共用基礎：場館官方行事曆的「每館設定」。
 *
 * crawler_sources 那一列仍是 parser_type = 'venue_calendar'，用 config.venueKey 指到這裡的一筆設定；
 * 之後新增場館只要：在這裡加一筆設定＋在 venueCalendar.ts 加一個 parser，並由 Dave 另外加 crawler_sources 列。
 * 高雄巨蛋的 source_key／venueKey／網址都沿用既有資料庫列（migration 067），不改名。
 */
import type { RegionCode } from '../regions'
import { REGION_TIME_ZONES } from '../timeZones'

/** 每種網站版型一個 parser。 */
export type VenueCalendarParserId = 'kaoarena' | 'tmc' | 'zepp' | 'kpmc' | 'taipei-arena'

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

/**
 * 台灣第一批（亞洲場次 PR 2）。四館都只讀列表頁：只收標題、日期（有就收開演時間）、場館、連結，
 * 不抓詳情頁、圖片或內文。robots／條款於 2026-11-30 重新確認（見 PR 說明）。
 */
export const TMC_VENUE_CALENDAR: VenueCalendarConfig = {
  venueKey: 'tmc',
  sourceKey: 'tmc-venue-calendar',
  listUrl: 'https://www.tmc.taipei/tw/blog/show',
  parserId: 'tmc',
  venue: { zh: '臺北流行音樂中心', en: 'Taipei Music Center' },
  cityZh: '台北',
  countryCode: 'TW',
  address: '臺北市南港區市民大道八段99號',
  locationHints: ['臺北流行音樂中心', '台北流行音樂中心', 'taipeimusiccenter', 'taipeimusiccentre', '市民大道八段99號', '市民大道8段99號'],
  categories: ['演唱會', '見面會'],
}

export const ZEPP_NEW_TAIPEI_VENUE_CALENDAR: VenueCalendarConfig = {
  venueKey: 'zepp-new-taipei',
  sourceKey: 'zepp-new-taipei-venue-calendar',
  // 只讀 Zepp 官方的場館行程頁；不抓宏匯廣場（商場）網站。
  listUrl: 'https://www.zepp.co.jp/hall/newtaipei/schedule/',
  parserId: 'zepp',
  venue: { zh: 'Zepp New Taipei', en: 'Zepp New Taipei', ja: 'Zepp New Taipei' },
  cityZh: '新北',
  countryCode: 'TW',
  address: '新北市新莊區新北大道四段3號8樓',
  locationHints: ['zeppnewtaipei', 'zepp新北', '新北大道四段3號', '新北大道4段3號'],
  categories: ['live'],
}

export const KPMC_VENUE_CALENDAR: VenueCalendarConfig = {
  venueKey: 'kpmc',
  sourceKey: 'kpmc-venue-calendar',
  listUrl: 'https://kpmc.com.tw/program/',
  parserId: 'kpmc',
  venue: { zh: '高雄流行音樂中心', en: 'Kaohsiung Music Center' },
  cityZh: '高雄',
  countryCode: 'TW',
  address: '高雄市鹽埕區真愛路1號',
  locationHints: ['高雄流行音樂中心', 'kaohsiungmusiccenter', 'kaohsiungmusiccentre', '真愛路1號'],
  // 官網分類「表演」（show_category 134）；展覽、課程、市集、其他不收
  categories: ['表演'],
}

export const TAIPEI_ARENA_VENUE_CALENDAR: VenueCalendarConfig = {
  venueKey: 'taipei-arena',
  sourceKey: 'taipei-arena-venue-calendar',
  // 官網「已公開(售票/派票)活動」列表（伺服器直接輸出 HTML）
  listUrl: 'https://www.arena.taipei/News_Photo.aspx?n=2E1489AFE4B1BEA1&sms=F9A95D3F5A5C2C68',
  parserId: 'taipei-arena',
  venue: { zh: '臺北小巨蛋', en: 'Taipei Arena' },
  cityZh: '台北',
  countryCode: 'TW',
  address: '臺北市松山區南京東路四段2號',
  locationHints: ['臺北小巨蛋', '台北小巨蛋', 'taipeiarena', '南京東路四段2號', '南京東路4段2號'],
  // 列表只有一種分類；標題寫取消／延期的會被改成 cancelled 而不收
  categories: ['已公開活動'],
}

export const VENUE_CALENDARS: Readonly<Record<string, VenueCalendarConfig>> = {
  [KAOARENA_VENUE_CALENDAR.venueKey]: KAOARENA_VENUE_CALENDAR,
  [TMC_VENUE_CALENDAR.venueKey]: TMC_VENUE_CALENDAR,
  [ZEPP_NEW_TAIPEI_VENUE_CALENDAR.venueKey]: ZEPP_NEW_TAIPEI_VENUE_CALENDAR,
  [KPMC_VENUE_CALENDAR.venueKey]: KPMC_VENUE_CALENDAR,
  [TAIPEI_ARENA_VENUE_CALENDAR.venueKey]: TAIPEI_ARENA_VENUE_CALENDAR,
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
