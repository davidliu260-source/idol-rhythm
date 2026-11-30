/**
 * 亞洲場次共用基礎：各國家／地區的場地當地時區。
 * 本站涵蓋的地區都沒有夏令時間，所以固定 UTC 位移就能把「場地當地鐘點」換成絕對時間。
 * buildIcs 用同一張表決定哪些地區能標成台北時區（UTC+8）。
 */
import { regionByCode, regionByCountryName, type RegionCode } from './regions'

export interface RegionTimeZone {
  /** IANA 時區名稱 */
  timeZone: string
  /** ISO 8601 位移，例如 +08:00 */
  utcOffset: string
}

export const REGION_TIME_ZONES: Readonly<Record<RegionCode, RegionTimeZone>> = {
  TW: { timeZone: 'Asia/Taipei', utcOffset: '+08:00' },
  HK: { timeZone: 'Asia/Hong_Kong', utcOffset: '+08:00' },
  MO: { timeZone: 'Asia/Macau', utcOffset: '+08:00' },
  SG: { timeZone: 'Asia/Singapore', utcOffset: '+08:00' },
  MY: { timeZone: 'Asia/Kuala_Lumpur', utcOffset: '+08:00' },
  PH: { timeZone: 'Asia/Manila', utcOffset: '+08:00' },
  TH: { timeZone: 'Asia/Bangkok', utcOffset: '+07:00' },
  JP: { timeZone: 'Asia/Tokyo', utcOffset: '+09:00' },
  KR: { timeZone: 'Asia/Seoul', utcOffset: '+09:00' },
}

/** 依國家代碼（優先）或國家名稱找場地時區；不在對照表 → null（呼叫端不要猜）。 */
export function regionTimeZone(input: { countryCode?: string | null; country?: string | null }): RegionTimeZone | null {
  const region = regionByCode(input.countryCode) ?? regionByCountryName(input.country)
  return region ? REGION_TIME_ZONES[region.code] : null
}

/** 與台北同為 UTC+8 的地區（ICS 只對這些地區輸出含鐘點的台北時區時間）。 */
export const UTC_PLUS_8_COUNTRY_CODES: ReadonlySet<RegionCode> = new Set(
  (Object.keys(REGION_TIME_ZONES) as RegionCode[]).filter(code => REGION_TIME_ZONES[code].utcOffset === '+08:00'),
)

const OFFSET = /^[+-](?:0\d|1[0-4]):[0-5]\d$/
const DATE = /^\d{4}-\d{2}-\d{2}$/
const CLOCK = /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/

/** 場地當地日期＋鐘點 → 帶位移的 ISO 字串（例：2026-12-19、19:00、+09:00 → 2026-12-19T19:00:00+09:00）。 */
export function localDateTimeToIso(date: string, clock: string, utcOffset: string): string {
  if (!DATE.test(date) || !CLOCK.test(clock) || !OFFSET.test(utcOffset)) {
    throw new RangeError(`無效的當地時間：${date} ${clock} ${utcOffset}`)
  }
  return `${date}T${clock.length === 5 ? `${clock}:00` : clock}${utcOffset}`
}

const dayFormatters = new Map<string, Intl.DateTimeFormat>()

/** 某個時區的「今天」（YYYY-MM-DD）。用來判斷場地當地是否已過期，不要一律用台北日切。 */
export function todayInTimeZone(timeZone: string, now: Date = new Date()): string {
  let formatter = dayFormatters.get(timeZone)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
    dayFormatters.set(timeZone, formatter)
  }
  const parts = formatter.formatToParts(now)
  const part = (type: string) => parts.find(p => p.type === type)!.value
  return `${part('year')}-${part('month')}-${part('day')}`
}
