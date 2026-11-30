// 國家／地區對照表要包含澳門、泰國、菲律賓；同一場比對要把英文／中文城市別名收成繁中正規名。
// 執行：node scripts/check-regions-mo-th-ph.mjs
// 只讀程式；不連網、不連資料庫、不讀 .env。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

registerHooks({
  resolve(specifier, context, nextResolve) {
    return nextResolve(
      specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier) ? `${specifier}.ts` : specifier,
      context,
    )
  },
})

const regions = await import('../src/lib/regions.ts')
const { buildIcs, usesTaipeiTimeZone } = await import('../src/lib/ics/buildIcs.ts')
const { canonicalCityKey, isSameShow } = await import('../src/lib/autoPublish/sameShow.ts')
const { evaluateCandidate } = await import('../src/lib/autoPublish/evaluateCandidate.ts')
const { buildCityDirectory, normalizeCityName } = await import('../src/lib/cities.ts')

const EXPECTED = [
  { code: 'TW', name: '台灣', flag: '🇹🇼' },
  { code: 'HK', name: '香港', flag: '🇭🇰' },
  { code: 'MO', name: '澳門', flag: '🇲🇴' },
  { code: 'SG', name: '新加坡', flag: '🇸🇬' },
  { code: 'MY', name: '馬來西亞', flag: '🇲🇾' },
  { code: 'TH', name: '泰國', flag: '🇹🇭' },
  { code: 'PH', name: '菲律賓', flag: '🇵🇭' },
  { code: 'JP', name: '日本', flag: '🇯🇵' },
  { code: 'KR', name: '韓國', flag: '🇰🇷' },
]

test('REGIONS 含澳門／泰國／菲律賓，既有六筆相對順序不變', () => {
  assert.deepEqual([...regions.REGIONS], EXPECTED)
  const codes = regions.REGIONS.map((r) => r.code)
  const previous = ['TW', 'HK', 'SG', 'MY', 'JP', 'KR']
  const previousIdx = previous.map((c) => codes.indexOf(c))
  assert.ok(previousIdx.every((i) => i >= 0), '既有六個代碼都還在')
  assert.deepEqual(previousIdx, [...previousIdx].sort((a, b) => a - b), '既有六個代碼的相對順序不能改')
})

test('regionByCode／regionByCountryName／resolveCountryFields 認得出新代碼', () => {
  assert.deepEqual(regions.regionByCode('mo'), { code: 'MO', name: '澳門', flag: '🇲🇴' })
  assert.deepEqual(regions.regionByCode('TH'), { code: 'TH', name: '泰國', flag: '🇹🇭' })
  assert.deepEqual(regions.regionByCode('ph'), { code: 'PH', name: '菲律賓', flag: '🇵🇭' })
  assert.equal(regions.regionByCountryName('澳門').code, 'MO')
  assert.equal(regions.regionByCountryName('泰國').code, 'TH')
  assert.equal(regions.regionByCountryName('菲律賓').code, 'PH')
  assert.equal(regions.regionByCode('US'), null)
  assert.deepEqual(
    regions.resolveCountryFields({ countryCode: 'PH', country: '亂填', countryFlag: '' }),
    { country_code: 'PH', country: '菲律賓', country_flag: '🇵🇭' },
  )
  assert.deepEqual(
    regions.resolveCountryFields({ countryCode: 'TH', country: '', countryFlag: '' }),
    { country_code: 'TH', country: '泰國', country_flag: '🇹🇭' },
  )
  assert.deepEqual(
    regions.resolveCountryFields({ countryCode: 'MO', country: '', countryFlag: '' }),
    { country_code: 'MO', country: '澳門', country_flag: '🇲🇴' },
  )
  // 「其他」仍保留手填文字，不自創代碼
  assert.deepEqual(
    regions.resolveCountryFields({ countryCode: '', country: ' 印尼 ', countryFlag: '🇮🇩' }),
    { country_code: null, country: '印尼', country_flag: '🇮🇩' },
  )
})

test('後台國家下拉用 REGIONS 產出選項，三個新代碼會出現', () => {
  const src = readFileSync(new URL('../src/app/admin/events/TicketSalesEditor.tsx', import.meta.url), 'utf8')
  assert.match(src, /import \{ REGIONS \} from '@\/lib\/regions'/)
  assert.match(src, /REGIONS\.map\(\(r\) => <option key=\{r\.code\} value=\{r\.code\}>/)
  assert.doesNotMatch(src, /code: 'MO'|value="MO"|value="TH"|value="PH"/, '下拉不該寫死新代碼，應跟 REGIONS 走')
})

test('ICS：澳門／菲律賓是 UTC+8 無夏令時間，用台北時區；泰國是 UTC+7，維持全天', () => {
  assert.equal(usesTaipeiTimeZone({ countryCode: 'MO' }), true)
  assert.equal(usesTaipeiTimeZone({ country: '澳門' }), true)
  assert.equal(usesTaipeiTimeZone({ countryCode: 'PH' }), true)
  assert.equal(usesTaipeiTimeZone({ country: '菲律賓' }), true)
  assert.equal(usesTaipeiTimeZone({ countryCode: 'TH' }), false)
  assert.equal(usesTaipeiTimeZone({ country: '泰國' }), false)

  const source = { level: 'official', label: '官方' }
  const event = (id, over) => ({
    id, idolId: 'test', title: id, date: '2026-11-29', time: '19:00',
    status: 'confirmed', source, ...over,
  })
  const origin = 'https://idolrhythm.com'
  const ph = buildIcs('測試', [event('ph', { countryCode: 'PH', country: '菲律賓', venueName: 'Philippine Sports Stadium' })], origin)
  assert.match(ph, /DTSTART;TZID=Asia\/Taipei:20261129T190000/)
  const mo = buildIcs('測試', [event('mo', { countryCode: 'MO', country: '澳門' })], origin)
  assert.match(mo, /DTSTART;TZID=Asia\/Taipei:20261129T190000/)
  const th = buildIcs('測試', [event('th', { countryCode: 'TH', country: '泰國' })], origin)
  assert.match(th, /DTSTART;VALUE=DATE:20261129/)
  assert.doesNotMatch(th, /TZID=Asia\/Taipei:20261129T190000/)
})

test('資料庫 country_code 限制仍是兩碼大寫或 NULL，沒有寫死國家清單', () => {
  const sql = readFileSync(new URL('../supabase/migrations/073_t35_ticket_sales_country_time_status.sql', import.meta.url), 'utf8')
  assert.match(sql, /CHECK \(country_code IS NULL OR country_code ~ '\^\[A-Z\]\{2\}\$'\)/)
  assert.doesNotMatch(
    sql,
    /CHECK \(country_code IS NULL OR country_code IN \(/,
    '不可把 country_code 收成固定枚舉，否則加 MO／TH／PH 會需要 migration',
  )
})


test('城市別名：正規名用繁中；大小寫／空白／全形視為相同；沒有別名的維持自身正規化', () => {
  const same = (aliases, canonical) => {
    for (const alias of aliases) {
      assert.equal(canonicalCityKey(alias), canonical, alias)
    }
  }
  same(['台北', 'Taipei', '臺北', '타이베이'], '台北')
  same(['新北', 'New Taipei'], '新北')
  same(['桃園', 'Taoyuan'], '桃園')
  same(['台中', 'Taichung', '臺中'], '台中')
  same(['台南', 'Tainan'], '台南')
  same(['高雄', 'Kaohsiung'], '高雄')
  same(['新竹', 'Hsinchu'], '新竹')
  same(['基隆', 'Keelung'], '基隆')
  same(['東京', 'Tokyo', '东京', '도쿄', '  Ｔｏｋｙｏ  '], '東京')
  same(['橫濱', 'Yokohama', '横浜'], '橫濱')
  same(['大阪', 'Osaka'], '大阪')
  same(['名古屋', 'Nagoya'], '名古屋')
  same(['福岡', 'Fukuoka'], '福岡')
  same(['埼玉', 'Saitama', 'さいたま'], '埼玉')
  same(['船橋', 'Funabashi', 'TOKYO-BAY'], '船橋')
  same(['札幌', 'Sapporo'], '札幌')
  same(['首爾', 'Seoul', '서울', '漢城'], '首爾')
  same(['仁川', 'Incheon', '인천'], '仁川')
  same(['釜山', 'Busan', 'Pusan', '부산'], '釜山')
  same(['香港', 'Hong Kong', '홍콩', 'hong  kong'], '香港')
  same(['澳門', 'Macau', 'Macao', '澳门'], '澳門')
  same(['新加坡', 'Singapore', '싱가포르'], '新加坡')
  same(['吉隆坡', 'Kuala Lumpur'], '吉隆坡')
  same(['檳城', 'Penang'], '檳城')
  same(['曼谷', 'Bangkok', '방콕', 'กรุงเทพ'], '曼谷')
  same(['馬尼拉', 'Manila', '마닐라', 'Pasay', 'Quezon City', 'Metro Manila'], '馬尼拉')
  same(['布拉干', 'Bulacan', 'Bocaue', '  Ｂｕｌａｃａｎ  '], '布拉干')

  assert.notEqual(canonicalCityKey('Tokyo'), canonicalCityKey('TOKYO-BAY'))
  assert.notEqual(canonicalCityKey('台北'), canonicalCityKey('新北'))
  assert.notEqual(canonicalCityKey('Manila'), canonicalCityKey('Bulacan'))
  assert.notEqual(canonicalCityKey('馬尼拉'), canonicalCityKey('布拉干'))
  assert.notEqual(canonicalCityKey('Pasay'), canonicalCityKey('Bocaue'))

  // 沒有別名：不改成別的城市，但大小寫／空白／全形仍視為同一座
  assert.equal(canonicalCityKey('Jakarta'), canonicalCityKey('  ｊａｋａｒｔａ  '))
  assert.notEqual(canonicalCityKey('Jakarta'), '雅加達')
  assert.equal(canonicalCityKey(''), null)
  assert.equal(canonicalCityKey(null), null)
})

test('城市列表顯示不受別名表影響（只改比對，不重寫資料）', () => {
  assert.equal(normalizeCityName('Bulacan'), 'Bulacan')
  assert.equal(normalizeCityName('Tokyo'), 'Tokyo')
  assert.equal(normalizeCityName('臺北'), '台北')
  const now = new Date('2026-11-30T00:00:00+08:00')
  const { otherCities, taiwanCities } = buildCityDirectory([
    { city: 'Tokyo', date: '2026-12-19' },
    { city: '東京', date: '2026-12-20' },
    { city: 'Bulacan', date: '2027-03-13' },
  ], now)
  assert.deepEqual(taiwanCities.map((c) => c.name).slice(0, 1), ['台北'])
  assert.deepEqual(new Set(otherCities.map((c) => c.name)), new Set(['Tokyo', '東京', 'Bulacan']))
  const citiesSrc = readFileSync(new URL('../src/lib/cities.ts', import.meta.url), 'utf8')
  assert.doesNotMatch(citiesSrc, /canonicalCityKey|CITY_ALIAS/, '城市列表不得引用比對用別名表')
})

test('候選城市 Bulacan 會併入保留列城市「布拉干」；Manila 封鎖列仍擋 Manila／馬尼拉，但不擋布拉干', () => {
  const DATE = '2027-03-13'
  const now = new Date('2026-11-25T02:00:00Z')
  const idol = { id: 'bts', name: 'BTS', is_active: true }
  const source = {
    id: 'cs-jyp', source_key: 'jyp', name: 'Notice', parser_type: 'jyp_notice',
    source_type: 'official_website', source_url: 'https://example.com/notice',
  }
  const cand = (over = {}) => ({
    id: 'c1', review_status: 'pending', raw_title: 'BTS LIVE', raw_content: null,
    raw_data: { crawler_source_id: source.id, parser_type: source.parser_type },
    detected_idol_id: 'bts', detected_event_type: 'concert', detected_date: DATE,
    detected_city: 'Bulacan', detected_venue_name: null, detected_address: null,
    location_name_zh: null, source_url: `${source.source_url}#a`, source_name: source.name,
    source_type: source.source_type, ai_confidence: null, approved_event_id: null,
    created_at: '2026-11-20T00:00:00Z', ...over,
  })
  const ev = (over = {}) => ({
    id: 'e-keep', idol_id: 'bts', title: 'BTS LIVE', date: DATE,
    is_published: true, trust_level: 'media', status: 'confirmed',
    auto_publish_blocked: false, city: '布拉干', venue_name: null, ...over,
  })
  const ctx = (events) => ({ now, idols: [idol], crawlerSources: [source], events, eventSources: [] })

  assert.ok(isSameShow({ idolId: 'bts', date: DATE, city: 'Bulacan' }, { idolId: 'bts', date: DATE, city: '布拉干' }))
  assert.ok(isSameShow({ idolId: 'bts', date: DATE, city: 'Manila' }, { idolId: 'bts', date: DATE, city: '馬尼拉' }))
  assert.ok(!isSameShow({ idolId: 'bts', date: DATE, city: 'Manila' }, { idolId: 'bts', date: DATE, city: '布拉干' }))
  assert.ok(!isSameShow({ idolId: 'bts', date: DATE, city: 'Manila' }, { idolId: 'bts', date: DATE, city: 'Bulacan' }))

  const merged = evaluateCandidate(cand({ detected_city: 'Bulacan' }), ctx([ev({ city: '布拉干' })]))
  assert.equal(merged.action, 'merge')
  assert.equal(merged.existingEventId, 'e-keep')

  const blocker = ev({
    id: 'e-drop', city: 'Manila', is_published: false, auto_publish_blocked: true, trust_level: 'aggregator',
  })
  const blockedEn = evaluateCandidate(cand({ detected_city: 'Manila' }), ctx([blocker]))
  assert.equal(blockedEn.action, 'skip')
  assert.equal(blockedEn.skipReason, 'auto_publish_blocked')
  assert.equal(blockedEn.existingEventId, 'e-drop')
  const blockedZh = evaluateCandidate(cand({ detected_city: '馬尼拉' }), ctx([blocker]))
  assert.equal(blockedZh.action, 'skip')
  assert.equal(blockedZh.skipReason, 'auto_publish_blocked')
  assert.equal(blockedZh.existingEventId, 'e-drop')

  // 標題刻意寫成不一樣，避免走到「同標題」那條舊的重複判斷；這裡只驗證城市別名。
  const notBlocked = evaluateCandidate(
    cand({ detected_city: 'Bulacan', raw_title: 'BTS WORLD TOUR IN BULACAN' }),
    ctx([blocker]),
  )
  assert.notEqual(notBlocked.skipReason, 'auto_publish_blocked')
  assert.notEqual(notBlocked.action, 'skip')
  assert.equal(notBlocked.action, 'publish_official')

  const notMerged = evaluateCandidate(
    cand({ detected_city: 'Manila', raw_title: 'BTS WORLD TOUR IN MANILA' }),
    ctx([ev({ city: '布拉干' })]),
  )
  assert.notEqual(notMerged.action, 'merge')
  assert.notEqual(notMerged.skipReason, 'auto_publish_blocked')
  assert.equal(notMerged.action, 'publish_official')
})
