/**
 * T35 B-4：「同一場」判斷——同一藝人＋同一天＋同一城市（或同一場館），不論標題語言或來源。
 * 只用於程式去重與後台「可能重複」清單；**不加 DB 唯一索引**（多藝人同台、同日雙場會誤傷）。
 */
import { toDateKey } from '../taipeiDate'
import { inferTaiwanCity, refineEventCategory } from '../crawlers/taiwanEventCleanup'
import { lookupVenue, squashPlaceText } from '../venueAliases'
import type { EventSubType, EventType } from '../types'

/**
 * 比對用的英／中／其他語言城市別名 → 繁體中文正規名（與補城市貼上單一致）。
 * 只用於同一場／去重／封鎖列比對，不改城市列表或資料庫裡的寫法。
 * 台灣城市仍先交給 inferTaiwanCity（含新北與台北的區分、場館線索）。
 *
 * 馬尼拉：Pasay（SM MOA Arena）、Quezon City（亞瑞塔等）與 Metro Manila
 * 都歸到「馬尼拉」，因為爬蟲常把這幾個寫成 Manila。布拉干／Bocaue
 * （Philippine Arena）不歸到馬尼拉，避免擋錯場。
 * 曼谷：IMPACT Arena 在暖武里府（Nonthaburi／Pak Kret），對外多寫曼谷，所以一併歸到曼谷。
 */
const CITY_ALIAS_GROUPS: ReadonlyArray<readonly [canonical: string, aliases: readonly string[]]> = [
  ['香港', ['Hong Kong', '香港', '홍콩', 'HK', 'ホンコン']],
  ['澳門', ['Macau', 'Macao', '澳門', '澳门', '마카오', 'マカオ']],
  ['新加坡', ['Singapore', '新加坡', '싱가포르', 'SG', 'シンガポール']],
  ['吉隆坡', ['Kuala Lumpur', '吉隆坡', '쿠알라룸푸르', 'KL', 'クアラルンプール', 'Bukit Jalil', '武吉加里爾']],
  ['檳城', ['Penang', '檳城', '槟城']],
  ['東京', ['Tokyo', '東京', '东京', '도쿄', 'とうきょう', '東京都']],
  ['橫濱', ['Yokohama', '橫濱', '横浜', '横滨', '横浜市', '요코하마']],
  ['大阪', ['Osaka', '大阪', '오사카', '大阪市']],
  ['名古屋', ['Nagoya', '名古屋', '名古屋市', '나고야']],
  ['福岡', ['Fukuoka', '福岡', '福冈', '福岡市', '후쿠오카']],
  ['神戶', ['Kobe', '神戶', '神戸', '神户', '神戸市', '고베']],
  ['千葉', ['Chiba', '千葉', '千叶', '千葉市', '지바']],
  ['埼玉', ['Saitama', '埼玉', 'さいたま', 'さいたま市', '사이타마']],
  ['船橋', ['Funabashi', '船橋', '船桥', '船橋市', '후나바시', 'TOKYO-BAY', 'Tokyo Bay', 'LaLa arena TOKYO-BAY']],
  ['札幌', ['Sapporo', '札幌', '札幌市', '삿포로']],
  ['首爾', ['Seoul', '首爾', '首尔', '서울', '서울시', '서울특별시', '漢城', '汉城', 'ソウル']],
  ['仁川', ['Incheon', '仁川', '인천']],
  ['釜山', ['Busan', 'Pusan', '釜山', '부산']],
  ['曼谷', ['Bangkok', '曼谷', '방콕', 'กรุงเทพ', 'กรุงเทพฯ', 'กรุงเทพมหานคร', 'バンコク', 'Nonthaburi', '暖武里', 'Pak Kret']],
  ['馬尼拉', ['Manila', '馬尼拉', '马尼拉', '마닐라', 'Metro Manila', 'Pasay', 'Pasay City', 'Quezon City', 'マニラ']],
  ['布拉干', ['Bulacan', '布拉干', 'Bocaue', 'Bocaue, Bulacan', 'Ciudad de Victoria']],
]

const squash = squashPlaceText

const ALIAS_TO_CANONICAL = (() => {
  const map = new Map<string, string>()
  for (const [canonical, aliases] of CITY_ALIAS_GROUPS) {
    for (const alias of aliases) map.set(squash(alias), canonical)
  }
  return map
})()

/** 城市鍵：台北／Taipei → 「台北」；Singapore／新加坡 → 「新加坡」；沒有別名的城市只做大小寫／空白／全形正規化。 */
export function canonicalCityKey(city: string | null | undefined): string | null {
  const text = city?.normalize('NFKC').trim()
  if (!text) return null
  const tw = inferTaiwanCity({ title: '', venueName: text })
  if (tw) return tw
  const key = squash(text)
  if (!key) return null
  return ALIAS_TO_CANONICAL.get(key) ?? key
}

/**
 * 場館鍵：認得的場館（src/lib/venueAliases.ts，中／英／日／韓）→ 同一個代號；
 * 不認得的只做大小寫／空白／全形正規化。供「同一場館」比對。
 */
export function canonicalVenueKey(venue: string | null | undefined): string | null {
  const text = venue?.trim()
  if (!text) return null
  const known = lookupVenue(text)
  if (known) return `venue:${known.key}`
  return squash(text) || null
}

/**
 * 比對用城市鍵：城市欄有值就用城市欄（別名正規化，行為與改版前相同）；
 * 城市欄空白、但場館認得時，才補用場館所在城市（例：只寫 Philippine Arena → 布拉干）。
 * 不用場館去覆蓋已寫的城市，避免改變既有的封鎖／合併結果。
 */
export function showCityKey(city: string | null | undefined, venue?: string | null): string | null {
  const stated = canonicalCityKey(city)
  if (stated) return stated
  const known = lookupVenue(venue)
  return known ? canonicalCityKey(known.city) : null
}

/**
 * 明確不同種類的活動（同日同場館的簽名會與演唱會不是同一場）。演唱會以外的 type 或未分類 → null（視為可比）。
 * 先用建活動時同一套 refineEventCategory 正規化，避免「官方公告（official）」與已建成 concert 的同一場被誤判成不同。
 */
const DISTINCT_SUBTYPES = new Set(['fanmeet', 'fansign', 'popup_store', 'exhibition', 'birthday_cafe', 'award', 'musicshow', 'variety', 'interview', 'release', 'magazine', 'brand_event'])
export function showKind(input: { title?: string | null; type?: string | null; subType?: string | null }): string | null {
  const refined = refineEventCategory({ title: input.title ?? '', type: (input.type ?? null) as EventType | null, subType: (input.subType ?? null) as EventSubType | null })
  if (refined.subType && DISTINCT_SUBTYPES.has(refined.subType)) return refined.subType
  return refined.type === 'concert' ? 'concert' : null
}

export interface SameShowInput {
  idolId: string | null | undefined
  date: string | null | undefined
  city?: string | null
  venue?: string | null
  /** T35 審查 S2：showKind() 的結果；兩邊都有值且不同 → 不是同一場 */
  kind?: string | null
}

/** 同藝人、同日、種類不衝突，且城市鍵（城市空白時用已知場館所在城市）相同或場館鍵相同 → 視為同一場。缺藝人／日期／地點任一 → false。 */
export function isSameShow(a: SameShowInput, b: SameShowInput): boolean {
  if (!a.idolId || a.idolId !== b.idolId) return false
  if (a.kind && b.kind && a.kind !== b.kind) return false
  const da = toDateKey(a.date), db = toDateKey(b.date)
  if (!da || da !== db) return false
  const ca = showCityKey(a.city, a.venue), cb = showCityKey(b.city, b.venue)
  if (ca && ca === cb) return true
  const va = canonicalVenueKey(a.venue), vb = canonicalVenueKey(b.venue)
  return !!va && va === vb
}

export interface DuplicateCandidateEvent {
  id: string
  idol_id: string
  date: string
  start_date?: string | null
  city?: string | null
  venue_name?: string | null
}

/** 後台「可能重複」清單：依 藝人＋日期＋城市鍵 分組，只回傳 2 列以上的組。 */
export function groupPossibleDuplicates<T extends DuplicateCandidateEvent>(events: readonly T[]): T[][] {
  const groups = new Map<string, T[]>()
  for (const e of events) {
    const date = toDateKey(e.start_date ?? e.date)
    const city = showCityKey(e.city, e.venue_name)
    if (!date || !city) continue
    const key = `${e.idol_id}|${date}|${city}`
    groups.set(key, [...(groups.get(key) ?? []), e])
  }
  return Array.from(groups.values()).filter(g => g.length > 1)
}
