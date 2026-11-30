/**
 * 亞洲場次共用基礎：場館跨語言別名（中／英／日／韓／當地語言 → 同一個場館代號）。
 * 只用於「同一場」比對與去重；不改資料庫或畫面上的場館寫法。
 *
 * 規則：
 * - 別名「整串相等」才算（正規化後），不做子字串比對，避免「K-ARENA 高雄巨蛋」對到「K-Arena 橫濱」。
 *   所以單獨的「K-Arena」「The Kallang」這類會撞名的寫法刻意不收。
 * - 對照表裡的 city 是繁中城市（與 sameShow 的城市別名同一套寫法）；場館已知時，比對用場館所在城市。
 * - 不認得的場館原樣傳回（只做大小寫／空白／全形正規化）。
 */
import type { RegionCode } from './regions'

export interface VenueAliasGroup {
  /** 比對用代號（不寫進資料庫） */
  key: string
  /** 繁中名稱 */
  zh: string
  /** 繁中城市（比對用正規名） */
  city: string
  countryCode: RegionCode
  aliases: readonly string[]
}

export const VENUE_ALIAS_GROUPS: readonly VenueAliasGroup[] = [
  // 台灣
  { key: 'kaoarena', zh: '高雄巨蛋', city: '高雄', countryCode: 'TW', aliases: ['高雄巨蛋', 'Kaohsiung Arena', 'K-ARENA 高雄巨蛋', '高雄巨蛋 K-ARENA', 'Kaoarena', '高雄巨蛋 KAOHSIUNG ARENA'] },
  { key: 'taipei-dome', zh: '臺北大巨蛋', city: '台北', countryCode: 'TW', aliases: ['臺北大巨蛋', '台北大巨蛋', 'Taipei Dome', '大巨蛋'] },
  { key: 'taipei-arena', zh: '臺北小巨蛋', city: '台北', countryCode: 'TW', aliases: ['臺北小巨蛋', '台北小巨蛋', '小巨蛋', 'Taipei Arena'] },
  { key: 'taipei-music-center', zh: '臺北流行音樂中心', city: '台北', countryCode: 'TW', aliases: ['臺北流行音樂中心', '台北流行音樂中心', '北流', 'Taipei Music Center', 'Taipei Music Centre', '臺北流行音樂中心表演廳', '台北流行音樂中心表演廳'] },
  { key: 'zepp-new-taipei', zh: 'Zepp New Taipei', city: '新北', countryCode: 'TW', aliases: ['Zepp New Taipei', 'Zepp 新北', 'ZeppNewTaipei'] },
  { key: 'kaohsiung-music-center', zh: '高雄流行音樂中心', city: '高雄', countryCode: 'TW', aliases: ['高雄流行音樂中心', '高流', 'Kaohsiung Music Center', 'Kaohsiung Music Centre', '高雄流行音樂中心海音館', '高流海音館'] },
  // 日本
  { key: 'tokyo-dome', zh: '東京巨蛋', city: '東京', countryCode: 'JP', aliases: ['東京巨蛋', '东京巨蛋', '東京ドーム', 'Tokyo Dome', '도쿄돔', '도쿄 돔'] },
  { key: 'k-arena-yokohama', zh: 'K-Arena 橫濱', city: '橫濱', countryCode: 'JP', aliases: ['K-Arena 橫濱', 'K-Arena 横浜', 'K-Arena Yokohama', 'Kアリーナ横浜', 'Kアリーナ 横浜', 'K아레나 요코하마', 'K-아레나 요코하마'] },
  { key: 'kyocera-dome-osaka', zh: '京瓷巨蛋大阪', city: '大阪', countryCode: 'JP', aliases: ['京瓷巨蛋', '京瓷巨蛋大阪', '大阪京瓷巨蛋', 'Kyocera Dome', 'Kyocera Dome Osaka', '京セラドーム', '京セラドーム大阪', '교세라돔', '교세라 돔 오사카', '교세라돔 오사카'] },
  { key: 'lala-arena-tokyo-bay', zh: 'LaLa arena TOKYO-BAY', city: '船橋', countryCode: 'JP', aliases: ['LaLa arena TOKYO-BAY', 'LaLa Arena Tokyo Bay', 'LaLa arena', 'ららアリーナ', 'ららアリーナ 東京ベイ', 'ららアリーナ東京ベイ', 'LaLa 體育館'] },
  { key: 'saitama-super-arena', zh: '埼玉超級競技場', city: '埼玉', countryCode: 'JP', aliases: ['GMOアリーナさいたま', 'GMO Arena Saitama', 'さいたまスーパーアリーナ', 'Saitama Super Arena', '埼玉超級競技場', '埼玉超級巨蛋', '埼玉超級體育館', '사이타마 슈퍼 아레나'] },
  // 香港、澳門
  { key: 'asiaworld-expo', zh: '亞洲國際博覽館', city: '香港', countryCode: 'HK', aliases: ['亞洲國際博覽館', '亚洲国际博览馆', '亞博館', 'AsiaWorld-Expo', 'AsiaWorld Expo', 'AWE', 'AsiaWorld-Arena', 'AsiaWorld-Expo Arena', '亞洲國際博覽館 Arena', '亞洲國際博覽館 AsiaWorld-Arena'] },
  { key: 'galaxy-arena', zh: '銀河綜藝館', city: '澳門', countryCode: 'MO', aliases: ['銀河綜藝館', '银河综艺馆', '澳門銀河綜藝館', 'Galaxy Arena', 'Galaxy Arena Macau', '갤럭시 아레나'] },
  { key: 'kai-tak-stadium', zh: '啟德主場館', city: '香港', countryCode: 'HK', aliases: ['啟德主場館', '启德主场馆', '啟德體育場', '启德体育场', '啟德體育園主場館', '启德体育园主场馆', 'Kai Tak Stadium'] },
  { key: 'kai-tak-arena', zh: '啟德體藝館', city: '香港', countryCode: 'HK', aliases: ['啟德體藝館', '启德体艺馆', 'Kai Tak Arena'] },
  // 菲律賓：Philippine Arena 與 Philippine Sports Stadium 同在布拉干 Bocaue，但是不同場館。
  // 「菲律賓體育館」沿用 BTS 布拉干場保留列的中文地點寫法，指 Philippine Sports Stadium（刻意保留）。
  { key: 'philippine-arena', zh: '菲律賓競技場', city: '布拉干', countryCode: 'PH', aliases: ['Philippine Arena', '菲律賓競技場', '菲律宾竞技场', '필리핀 아레나'] },
  { key: 'philippine-sports-stadium', zh: '菲律賓體育館', city: '布拉干', countryCode: 'PH', aliases: ['Philippine Sports Stadium', '菲律賓體育館', '菲律宾体育馆'] },
  { key: 'sm-moa-arena', zh: 'SM MOA Arena', city: '馬尼拉', countryCode: 'PH', aliases: ['SM Mall of Asia Arena', 'SM MOA Arena', 'MOA Arena', 'Mall of Asia Arena', 'SM亞洲商城體育館'] },
  // 韓國
  { key: 'kspo-dome', zh: 'KSPO DOME', city: '首爾', countryCode: 'KR', aliases: ['KSPO DOME', 'KSPO 巨蛋', 'KSPO돔', 'KSPO 돔', '올림픽체조경기장', 'Olympic Gymnastics Arena', '奧林匹克體操競技場', '奧林匹克體操館'] },
  { key: 'gocheok-sky-dome', zh: '高尺天空巨蛋', city: '首爾', countryCode: 'KR', aliases: ['高尺天空巨蛋', '高尺巨蛋', 'Gocheok Sky Dome', 'Gocheok Skydome', '고척스카이돔', '고척 스카이돔', '고척돔'] },
  { key: 'inspire-arena', zh: 'Inspire Arena', city: '仁川', countryCode: 'KR', aliases: ['Inspire Arena', 'INSPIRE Arena', '인스파이어 아레나', 'Inspire 競技場'] },
  // 新加坡（The Kallang 是園區名，底下有室內體育館與國家體育場，所以不收單獨的「The Kallang」）
  { key: 'singapore-indoor-stadium', zh: '新加坡室內體育館', city: '新加坡', countryCode: 'SG', aliases: ['Singapore Indoor Stadium', '新加坡室內體育館', '新加坡室内体育馆', 'The Kallang Singapore Indoor Stadium'] },
  { key: 'singapore-national-stadium', zh: '新加坡國家體育場', city: '新加坡', countryCode: 'SG', aliases: ['National Stadium Singapore', 'Singapore National Stadium', '新加坡國家體育場', '新加坡国家体育场', 'The Kallang National Stadium'] },
  // 泰國（IMPACT 在暖武里府，但對外多寫曼谷）
  { key: 'impact-arena', zh: 'IMPACT Arena', city: '曼谷', countryCode: 'TH', aliases: ['IMPACT Arena', 'IMPACT Arena Muang Thong Thani', 'อิมแพ็ค อารีน่า', 'IMPACT 體育館'] },
  // 馬來西亞（Axiata Arena 已更名 Unifi Arena）
  { key: 'unifi-arena', zh: 'Unifi Arena', city: '吉隆坡', countryCode: 'MY', aliases: ['Unifi Arena', 'Unifi Arena Bukit Jalil', 'Axiata Arena', 'Axiata Arena Bukit Jalil', 'Putra Indoor Stadium'] },
  { key: 'bukit-jalil-national-stadium', zh: '武吉加里爾國家體育場', city: '吉隆坡', countryCode: 'MY', aliases: ['Bukit Jalil National Stadium', 'National Stadium Bukit Jalil', '武吉加里爾國家體育場', '武吉加里尔国家体育场'] },
]

/** 括號內像地址（都道府縣市區、路號、城市名）才當成可剝掉的說明 */
const HALL_NOTE = /館|馆|廳|厅|ホール|会場|會場|ステージ|stage|hall|room|studio/i
const ADDRESS_NOTE = /[都府県縣区區]|[路街]\S*\d+\s*[號号]|\b(?:ward|district|prefecture)\b|^(?:tokyo|osaka|yokohama|seoul|incheon|busan|hong kong|macau|taipei|new taipei|kaohsiung|bangkok|manila|bulacan|singapore|kuala lumpur)$/i

/** 與 sameShow 的城市鍵同一套正規化：全形→半形、大小寫、臺→台、去掉空白與常見標點。 */
export const squashPlaceText = (v: string) =>
  v.normalize('NFKC').toLowerCase().replace(/臺/g, '台').replace(/[\s\-_.,·・()（）]/g, '')

const VENUE_BY_ALIAS = (() => {
  const map = new Map<string, VenueAliasGroup>()
  for (const group of VENUE_ALIAS_GROUPS) {
    for (const alias of [group.zh, ...group.aliases]) {
      const key = squashPlaceText(alias)
      const existing = map.get(key)
      if (existing && existing.key !== group.key) throw new Error(`場館別名重複：${alias}（${existing.key}／${group.key}）`)
      map.set(key, group)
    }
  }
  return map
})()

/**
 * 認得的場館 → 對照表那一組；不認得 → null。整串比對；
 * 另外只容許「地址類」的尾端括號說明（例：東京ドーム（東京都文京区）），
 * 括號裡是廳名（例：（シティホール）、（Hall 10））就不剝，避免把同園區不同廳併成主場館。
 */
export function lookupVenue(venue: string | null | undefined): VenueAliasGroup | null {
  const text = venue?.normalize('NFKC').trim()
  if (!text) return null
  const direct = VENUE_BY_ALIAS.get(squashPlaceText(text))
  if (direct) return direct
  const note = /\s*[（(]([^（）()]*)[）)]\s*$/.exec(text)
  if (!note || HALL_NOTE.test(note[1]) || !ADDRESS_NOTE.test(note[1].trim())) return null
  const withoutNote = text.slice(0, note.index).trim()
  return withoutNote ? VENUE_BY_ALIAS.get(squashPlaceText(withoutNote)) ?? null : null
}
