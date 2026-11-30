/**
 * T35 B-4：「同一場」判斷——同一藝人＋同一天＋同一城市（或同一場館），不論標題語言或來源。
 * 只用於程式去重與後台「可能重複」清單；**不加 DB 唯一索引**（多藝人同台、同日雙場會誤傷）。
 */
import { toDateKey } from '../taipeiDate'
import { inferTaiwanCity, refineEventCategory } from '../crawlers/taiwanEventCleanup'
import type { EventSubType, EventType } from '../types'

/**
 * 比對用的英／中／其他語言城市別名 → 繁體中文正規名（與補城市貼上單一致）。
 * 只用於同一場／去重／封鎖列比對，不改城市列表或資料庫裡的寫法。
 * 台灣城市仍先交給 inferTaiwanCity（含新北與台北的區分、場館線索）。
 *
 * 馬尼拉：Pasay（SM MOA Arena）、Quezon City（亞瑞塔等）與 Metro Manila
 * 都歸到「馬尼拉」，因為爬蟲常把這幾個寫成 Manila。布拉干／Bocaue
 * （Philippine Arena）不歸到馬尼拉，避免擋錯場。
 */
const CITY_ALIAS_GROUPS: ReadonlyArray<readonly [canonical: string, aliases: readonly string[]]> = [
  ['香港', ['Hong Kong', '香港', '홍콩', 'HK']],
  ['澳門', ['Macau', 'Macao', '澳門', '澳门', '마카오']],
  ['新加坡', ['Singapore', '新加坡', '싱가포르', 'SG']],
  ['吉隆坡', ['Kuala Lumpur', '吉隆坡', '쿠알라룸푸르', 'KL']],
  ['檳城', ['Penang', '檳城', '槟城']],
  ['東京', ['Tokyo', '東京', '东京', '도쿄', 'とうきょう', '東京都']],
  ['橫濱', ['Yokohama', '橫濱', '横浜', '横滨', '横浜市']],
  ['大阪', ['Osaka', '大阪', '오사카', '大阪市']],
  ['名古屋', ['Nagoya', '名古屋', '名古屋市']],
  ['福岡', ['Fukuoka', '福岡', '福冈', '福岡市']],
  ['埼玉', ['Saitama', '埼玉', 'さいたま', 'さいたま市']],
  ['船橋', ['Funabashi', '船橋', '船桥', 'TOKYO-BAY', 'Tokyo Bay', 'LaLa arena TOKYO-BAY']],
  ['札幌', ['Sapporo', '札幌', '札幌市']],
  ['首爾', ['Seoul', '首爾', '首尔', '서울', '서울시', '서울특별시', '漢城', '汉城']],
  ['仁川', ['Incheon', '仁川', '인천']],
  ['釜山', ['Busan', 'Pusan', '釜山', '부산']],
  ['曼谷', ['Bangkok', '曼谷', '방콕', 'กรุงเทพ', 'กรุงเทพฯ', 'กรุงเทพมหานคร']],
  ['馬尼拉', ['Manila', '馬尼拉', '马尼拉', '마닐라', 'Metro Manila', 'Pasay', 'Pasay City', 'Quezon City']],
  ['布拉干', ['Bulacan', '布拉干', 'Bocaue', 'Bocaue, Bulacan']],
]

const squash = (v: string) => v.normalize('NFKC').toLowerCase().replace(/臺/g, '台').replace(/[\s\-_.,·・()（）]/g, '')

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

/** 場館鍵：只做正規化（不做跨語言），供「同一場館」比對。 */
export function canonicalVenueKey(venue: string | null | undefined): string | null {
  const text = venue?.trim()
  return text ? squash(text) || null : null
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

/** 同藝人、同日、種類不衝突，且城市鍵相同或場館鍵相同 → 視為同一場。缺藝人／日期／地點任一 → false。 */
export function isSameShow(a: SameShowInput, b: SameShowInput): boolean {
  if (!a.idolId || a.idolId !== b.idolId) return false
  if (a.kind && b.kind && a.kind !== b.kind) return false
  const da = toDateKey(a.date), db = toDateKey(b.date)
  if (!da || da !== db) return false
  const ca = canonicalCityKey(a.city), cb = canonicalCityKey(b.city)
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
    const city = canonicalCityKey(e.city)
    if (!date || !city) continue
    const key = `${e.idol_id}|${date}|${city}`
    groups.set(key, [...(groups.get(key) ?? []), e])
  }
  return Array.from(groups.values()).filter(g => g.length > 1)
}
