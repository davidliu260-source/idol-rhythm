// 亞洲場次第一批 PR 1：共用基礎（場館行事曆可設定、場館跨語言別名、各國時區）。
// 執行：node scripts/check-asia-venue-foundation.mjs
// 只讀程式與 fixtures；不連網、不連資料庫、不讀 .env。
//
// fixtures/kaoarena/foundation-golden-before.json 是改版前（origin/main ecb5eb2）的高雄巨蛋解析結果；
// 這裡用改版後的程式重算一次，必須逐字相同（同 source_hash／content_hash → 不會讓既有候選被標成內容變動）。
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { createRequire, registerHooks } from 'node:module'
import { test } from 'node:test'

const cheerioPath = createRequire(import.meta.url).resolve('cheerio')
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'cheerio') return nextResolve(cheerioPath, context)
    const path = context.parentURL?.endsWith('.ts') && specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier)
      ? `${specifier}.ts` : specifier
    return nextResolve(path, context)
  },
})

const v = await import('../src/lib/crawlers/venueCalendar.ts')
const cfg = await import('../src/lib/crawlers/venueCalendarConfig.ts')
const { runVenueCalendarFetcher } = await import('../src/lib/crawlers/runVenueCalendarFetcher.ts')
const tz = await import('../src/lib/timeZones.ts')
const regions = await import('../src/lib/regions.ts')
const { buildIcs, usesTaipeiTimeZone } = await import('../src/lib/ics/buildIcs.ts')
const { VENUE_ALIAS_GROUPS, lookupVenue } = await import('../src/lib/venueAliases.ts')
const { canonicalCityKey, canonicalVenueKey, isSameShow, showCityKey, groupPossibleDuplicates } = await import('../src/lib/autoPublish/sameShow.ts')
const { evaluateCandidate } = await import('../src/lib/autoPublish/evaluateCandidate.ts')

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const fx = (n) => read(`scripts/fixtures/kaoarena/${n}.html`)
const KAO = cfg.KAOARENA_VENUE_CALENDAR

// ── 1. 高雄巨蛋行為不變 ───────────────────────────────────────────────────────
test('高雄巨蛋：列表、篩選、候選內容（含 hash）與改版前逐字相同', () => {
  const idols = [['nct', 'NCT', ['NCT WISH']], ['nct-wish', 'NCT WISH'], ['super-junior', 'Super Junior'], ['tws', 'TWS'], ['plave', 'PLAVE'], ['treasure', 'TREASURE'], ['itzy', 'ITZY'], ['mamamoo', 'MAMAMOO'], ['nmixx', 'NMIXX'], ['exo', 'EXO']]
    .map(([slug, name, alt_names = []]) => ({ id: slug, slug, name, alt_names }))
  const parser = v.VENUE_CALENDAR_PARSERS[KAO.parserId]
  const urls = parser.listPageUrls(KAO, '2026-11-18')
  assert.deepEqual(urls, [2026, 2027].map((y) => `${v.KAOARENA_LIST_URL}?year=${y}`))
  const lists = [2026, 2027].map((y, i) => parser.parseList(fx(`CalendarList-${y}`), urls[i], KAO))
  const entries = lists.flatMap((l) => l.entries)
  const pick = (today) => {
    const sel = v.selectVenueEntries(entries, idols, today, KAO.categories)
    return { ...sel, eligible: sel.eligible.map(({ entry, idol }) => ({ entry, idolId: idol.id })) }
  }
  const sel = v.selectVenueEntries(entries, idols, '2026-01-01', KAO.categories)
  const source = { id: 'fixture', source_key: v.KAOARENA_SOURCE_KEY, name: '高雄巨蛋官方行事曆', parser_type: 'venue_calendar' }
  const detail = fx('CalendarDetail-281')
  const variants = { base: detail, noShowClock: detail.replace('23 日（六）5PM', '23 日（六）') }
  const candidates = []
  for (const { entry, idol } of sel.eligible) for (const [variant, html] of Object.entries(variants)) {
    candidates.push({ variant, detailId: entry.detailId, payload: parser.parseDetail(html, entry, idol.id, source, KAO) })
  }
  const loc = ['Kaohsiung Arena', '高雄巨蛋', 'K-ARENA 高雄巨蛋', '高雄市左營區博愛２路 ７５７ 號', '高雄國家體育場', '', null]
    .map((x) => [x, v.isVenueLocation(KAO, x)])
  const actual = JSON.parse(JSON.stringify({ lists, selection1118: pick('2026-11-18'), selection: pick('2026-01-01'), candidates, loc }))
  const golden = JSON.parse(read('scripts/fixtures/kaoarena/foundation-golden-before.json'))
  assert.ok(golden.candidates.length >= 10)
  assert.deepEqual(actual, golden)
  // 舊的匯出名稱仍可用（預設高雄巨蛋設定）
  assert.deepEqual(v.venueCandidateFromDetail(detail, sel.eligible[0].entry, 'x', source), parser.parseDetail(detail, sel.eligible[0].entry, 'x', source, KAO))
})

test('高雄巨蛋設定沿用資料庫既有列（migration 067）：source_key、網址、venueKey 不改名', () => {
  const sql = read('supabase/migrations/067_seed_kaoarena_venue_calendar.sql')
  assert.match(sql, new RegExp(`'${KAO.sourceKey}'`))
  assert.match(sql, new RegExp(`'${KAO.listUrl.replace(/[.?/]/g, '\\$&')}'`))
  assert.match(sql, new RegExp(`"venueKey":"${KAO.venueKey}"`))
  assert.match(sql, /'venue_calendar'/)
  assert.equal(KAO.sourceKey, 'kaoarena-venue-calendar')
  assert.equal(KAO.venueKey, 'kaoarena')
  assert.equal(KAO.listUrl, 'https://www.kaoarena.com.tw/Home/CalendarList')
  assert.equal(cfg.venueCalendarConfig('kaoarena'), KAO)
  for (const bad of ['toString', '__proto__', 'constructor', 'KAOARENA', '', null, undefined, 1]) assert.equal(cfg.venueCalendarConfig(bad), null, String(bad))
})

test('每一筆場館設定：有 parser、國家在對照表、時區與國家一致、網址是 https', () => {
  for (const [key, c] of Object.entries(cfg.VENUE_CALENDARS)) {
    assert.equal(c.venueKey, key)
    assert.ok(v.VENUE_CALENDAR_PARSERS[c.parserId], `${key} parser`)
    assert.ok(regions.regionByCode(c.countryCode), `${key} country`)
    assert.equal(cfg.venueTimeZone(c), tz.REGION_TIME_ZONES[c.countryCode].timeZone, `${key} timeZone`)
    assert.ok(!('timeZone' in c), `${key} 時區只由國家代碼決定`)
    assert.equal(new URL(c.listUrl).protocol, 'https:')
    assert.ok(c.venue.zh && c.venue.en && c.cityZh && c.locationHints.length)
    assert.equal(canonicalCityKey(c.cityZh), c.cityZh, `${key} 城市要是繁中正規名`)
  }
})

test('執行器：不認得的 venueKey 或網址不符 → 400，不去抓任何網頁', async (t) => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => { throw new Error('不應連網') })
  // id 留空：失敗時不寫 crawler_sources 狀態（這裡只驗證不會去抓網頁）
  const row = { id: '', source_key: 'x', name: 'x', parser_type: 'venue_calendar', source_url: KAO.listUrl, source_type: 'official_website', config: { venueKey: 'kaoarena' }, is_active: true }
  const supabase = (data) => ({
    from: () => {
      const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data, error: null }), update: () => ({ eq: () => ({ select: async () => ({ data: [{}], error: null }) }) }) }
      return q
    },
  })
  for (const data of [
    { ...row, config: { venueKey: 'tokyo-dome' } },
    { ...row, config: { venueKey: 'toString' } },
    { ...row, source_url: 'https://evil.example.com/Home/CalendarList' },
    { ...row, parser_type: 'yg_notice' },
  ]) {
    const r = await runVenueCalendarFetcher(supabase(data), { sourceKey: 'x', dryRun: true })
    assert.equal(r.status, 400, JSON.stringify(data))
    assert.match(r.errors.join('\n'), /來源設定不符合/)
  }
  assert.equal(fetchMock.mock.callCount(), 0)
})

// ── 2. 場館跨語言別名 ─────────────────────────────────────────────────────────
test('場館別名：同一場館不論中／英／日／韓寫法都得到同一個鍵', () => {
  const same = (...names) => {
    const keys = names.map(canonicalVenueKey)
    assert.ok(keys[0]?.startsWith('venue:'), names[0])
    for (let i = 1; i < keys.length; i++) assert.equal(keys[i], keys[0], `${names[i]} ↔ ${names[0]}`)
  }
  same('東京巨蛋', 'Tokyo Dome', '東京ドーム', 'TOKYO DOME', '도쿄돔', '東京ドーム（東京都文京区）')
  same('K-Arena 橫濱', 'K-Arena Yokohama', 'Kアリーナ横浜', 'K-ARENA YOKOHAMA')
  same('京瓷巨蛋', 'Kyocera Dome Osaka', '京セラドーム大阪', '京瓷巨蛋大阪')
  same('LaLa arena TOKYO-BAY', 'ららアリーナ 東京ベイ', 'ららアリーナ')
  same('亞洲國際博覽館', 'AsiaWorld-Expo', 'AWE', 'AsiaWorld-Arena')
  same('銀河綜藝館', 'Galaxy Arena', 'Galaxy Arena Macau')
  same('北流', '臺北流行音樂中心', '台北流行音樂中心', 'Taipei Music Center')
  same('Zepp New Taipei', 'ZEPP NEW TAIPEI')
  same('高流', '高雄流行音樂中心', 'Kaohsiung Music Center')
  same('臺北小巨蛋', '台北小巨蛋', 'Taipei Arena')
  same('高雄巨蛋', 'Kaohsiung Arena', 'K-ARENA 高雄巨蛋', 'k-arena  高雄巨蛋')
  same('GMOアリーナさいたま', 'Saitama Super Arena', 'さいたまスーパーアリーナ', '埼玉超級競技場')
  same('Philippine Arena', '菲律賓競技場')
  same('Philippine Sports Stadium', '菲律賓體育館')
  same('SM MOA Arena', 'SM Mall of Asia Arena', 'Mall of Asia Arena')
  same('KSPO DOME', 'KSPO Dome', 'KSPO돔', '올림픽체조경기장')
  same('Gocheok Sky Dome', '고척스카이돔', '高尺天空巨蛋')
  same('Inspire Arena', '인스파이어 아레나')
  same('Singapore Indoor Stadium', '新加坡室內體育館')
  same('IMPACT Arena', 'Impact Arena')
  same('Unifi Arena', 'Axiata Arena')
  same('臺北大巨蛋', 'Taipei Dome', '台北大巨蛋')
  same('啟德主場館', 'Kai Tak Stadium')
  same('啟德體藝館', 'Kai Tak Arena')
})

test('場館別名：容易撞名的不會被併在一起；不認得的原樣傳回', () => {
  assert.notEqual(canonicalVenueKey('K-ARENA 高雄巨蛋'), canonicalVenueKey('K-Arena Yokohama'))
  assert.equal(lookupVenue('K-Arena'), null, '單獨 K-Arena 有歧義，不收')
  assert.equal(lookupVenue('The Kallang'), null, 'The Kallang 是園區名，不收')
  assert.notEqual(canonicalVenueKey('Philippine Arena'), canonicalVenueKey('Philippine Sports Stadium'))
  assert.notEqual(canonicalVenueKey('Singapore Indoor Stadium'), canonicalVenueKey('National Stadium Singapore'))
  assert.notEqual(canonicalVenueKey('東京巨蛋'), canonicalVenueKey('京瓷巨蛋'))
  // 尾端括號只剝地址類說明；廳名不剝（同園區不同廳不併成主場館）
  assert.equal(lookupVenue('東京ドーム（東京都文京区）')?.key, 'tokyo-dome')
  assert.equal(lookupVenue('Tokyo Dome (Tokyo)')?.key, 'tokyo-dome')
  assert.equal(lookupVenue('東京ドーム（シティホール）'), null)
  assert.equal(lookupVenue('AsiaWorld-Expo (Hall 10)'), null)
  assert.equal(lookupVenue('高雄流行音樂中心（LIVE WAREHOUSE）'), null)
  assert.equal(lookupVenue('Tokyo Dome (City Hall)'), null)
  assert.equal(lookupVenue('亞洲國際博覽館（10號館）'), null)
  assert.equal(lookupVenue('東京ドーム（市民ホール）'), null)
  assert.equal(lookupVenue('高雄巨蛋（高雄市左營區博愛二路757號）')?.key, 'kaoarena')
  assert.equal(lookupVenue('Philippine Arena (Bulacan)')?.key, 'philippine-arena')
  assert.equal(lookupVenue('啟德體育園主場館')?.key, 'kai-tak-stadium')
  assert.notEqual(canonicalVenueKey('Kai Tak Stadium'), canonicalVenueKey('Kai Tak Arena'))
  // 子字串不算
  assert.equal(lookupVenue('東京巨蛋飯店'), null)
  assert.equal(lookupVenue('Tokyo Dome City Hall'), null)
  // 不認得 → 只做正規化（與改版前相同）
  assert.equal(canonicalVenueKey('Olympic Hall'), 'olympichall')
  assert.equal(canonicalVenueKey('  Ｏｌｙｍｐｉｃ  Hall '), 'olympichall')
  assert.equal(canonicalVenueKey(''), null)
  assert.equal(canonicalVenueKey(null), null)
  // 對照表本身：代號不重複、城市都是繁中正規名、國家在對照表
  const keys = VENUE_ALIAS_GROUPS.map((g) => g.key)
  assert.equal(new Set(keys).size, keys.length)
  for (const g of VENUE_ALIAS_GROUPS) {
    assert.equal(canonicalCityKey(g.city), g.city, `${g.key} city`)
    assert.ok(regions.regionByCode(g.countryCode), g.key)
    for (const alias of [g.zh, ...g.aliases]) assert.equal(lookupVenue(alias)?.key, g.key, alias)
  }
})

test('城市別名補齊（中／英／日／韓），不認得的原樣傳回', () => {
  const cases = { Yokohama: '橫濱', '요코하마': '橫濱', Saitama: '埼玉', '사이타마': '埼玉', Nagoya: '名古屋', '나고야': '名古屋', Fukuoka: '福岡', Incheon: '仁川', Busan: '釜山', Funabashi: '船橋', Kobe: '神戶', '神戸': '神戶', Chiba: '千葉', 'ソウル': '首爾', 'バンコク': '曼谷', Nonthaburi: '曼谷', 'マニラ': '馬尼拉', Bulacan: '布拉干', 'Ciudad de Victoria': '布拉干', 'Bukit Jalil': '吉隆坡', 'マカオ': '澳門', 'シンガポール': '新加坡' }
  for (const [alias, canonical] of Object.entries(cases)) assert.equal(canonicalCityKey(alias), canonical, alias)
  assert.notEqual(canonicalCityKey('Chiba'), canonicalCityKey('Funabashi'))
  assert.notEqual(canonicalCityKey('Manila'), canonicalCityKey('Bulacan'))
  assert.equal(canonicalCityKey('Jakarta'), 'jakarta')
})

test('同一場：場館別名＋城市別名；城市欄空白才用已知場館所在城市', () => {
  const D = '2027-03-13'
  const s = (city, venue, idolId = 'i') => ({ idolId, date: D, city, venue })
  assert.ok(isSameShow(s(null, 'Tokyo Dome'), s(null, '東京巨蛋')))
  assert.ok(isSameShow(s('Tokyo', null), s('東京', '東京ドーム')))
  assert.ok(isSameShow(s('Bulacan', null), s('布拉干', null)))
  assert.ok(isSameShow(s(null, 'Philippine Arena'), s('布拉干', null)), '城市空白 → 用場館所在城市')
  assert.ok(isSameShow(s(null, 'Philippine Arena'), s('Bulacan', null)))
  assert.ok(!isSameShow(s(null, 'Philippine Arena'), s('Manila', null)))
  assert.ok(!isSameShow(s(null, 'Tokyo Dome'), s(null, 'Kyocera Dome Osaka')))
  assert.ok(!isSameShow(s(null, 'Tokyo Dome'), s(null, '東京巨蛋', 'j')))
  assert.ok(!isSameShow(s(null, 'Tokyo Dome'), { idolId: 'i', date: '2027-03-14', venue: '東京巨蛋' }))
  // 已寫的城市不被場館覆蓋（與改版前相同）
  assert.equal(showCityKey('Taipei', '高雄巨蛋'), '台北')
  assert.equal(showCityKey(null, '高雄巨蛋'), '高雄')
  assert.equal(showCityKey(null, 'Unknown Hall'), null)
  assert.equal(showCityKey('', ''), null)
  // 可能重複清單：城市空白但場館已知 → 一起分組
  const groups = groupPossibleDuplicates([
    { id: 'a', idol_id: 'i', date: D, city: null, venue_name: 'Tokyo Dome' },
    { id: 'b', idol_id: 'i', date: D, city: '東京', venue_name: null },
    { id: 'c', idol_id: 'i', date: D, city: null, venue_name: 'Unknown Hall' },
  ])
  assert.deepEqual(groups.map((g) => g.map((e) => e.id)), [['a', 'b']])
})

test('Manila 封鎖列：仍擋 Manila／馬尼拉／SM MOA Arena（城市空白），不擋布拉干／Philippine Arena', () => {
  const DATE = '2027-03-13'
  const now = new Date('2026-11-25T02:00:00Z')
  const idol = { id: 'bts', name: 'BTS', is_active: true }
  const source = { id: 'cs-jyp', source_key: 'jyp', name: 'Notice', parser_type: 'jyp_notice', source_type: 'official_website', source_url: 'https://example.com/notice' }
  const cand = (over = {}) => ({
    id: 'c1', review_status: 'pending', raw_title: 'BTS WORLD TOUR', raw_content: null,
    raw_data: { crawler_source_id: source.id, parser_type: source.parser_type },
    detected_idol_id: 'bts', detected_event_type: 'concert', detected_date: DATE,
    detected_city: null, detected_venue_name: null, detected_address: null,
    location_name_zh: null, source_url: `${source.source_url}#a`, source_name: source.name,
    source_type: source.source_type, ai_confidence: null, approved_event_id: null,
    created_at: '2026-11-20T00:00:00Z', ...over,
  })
  const keep = { id: 'e-keep', idol_id: 'bts', title: 'BTS LIVE', date: DATE, is_published: true, trust_level: 'media', status: 'confirmed', auto_publish_blocked: false, city: '布拉干', venue_name: 'Philippine Sports Stadium' }
  const blocker = { id: 'e-drop', idol_id: 'bts', title: 'BTS LIVE', date: DATE, is_published: false, trust_level: 'aggregator', status: 'confirmed', auto_publish_blocked: true, city: 'Manila', venue_name: null }
  const ctx = (events) => ({ now, idols: [idol], crawlerSources: [source], events, eventSources: [] })
  for (const over of [{ detected_city: 'Manila' }, { detected_city: '馬尼拉' }, { detected_venue_name: 'SM MOA Arena' }]) {
    const d = evaluateCandidate(cand(over), ctx([keep, blocker]))
    assert.equal(d.action, 'skip', JSON.stringify(over)); assert.equal(d.skipReason, 'auto_publish_blocked'); assert.equal(d.existingEventId, 'e-drop')
  }
  for (const over of [{ detected_city: '布拉干' }, { detected_city: 'Bulacan' }, { detected_venue_name: 'Philippine Arena' }, { detected_venue_name: '菲律賓體育館' }]) {
    const d = evaluateCandidate(cand(over), ctx([keep, blocker]))
    assert.equal(d.action, 'merge', JSON.stringify(over)); assert.equal(d.existingEventId, 'e-keep')
  }
  // 只有封鎖列時，布拉干的新候選照常上架
  assert.equal(evaluateCandidate(cand({ detected_city: 'Bulacan' }), ctx([blocker])).action, 'publish_official')
})

// ── 3. 時區 ────────────────────────────────────────────────────────────────────
test('時區表：日韓 +9、泰國 +7、其餘 +8；每個國家都有、IANA 名稱有效且沒有夏令時間', () => {
  const expected = { TW: '+08:00', HK: '+08:00', MO: '+08:00', SG: '+08:00', MY: '+08:00', PH: '+08:00', TH: '+07:00', JP: '+09:00', KR: '+09:00' }
  assert.deepEqual(Object.keys(tz.REGION_TIME_ZONES).sort(), regions.REGIONS.map((r) => r.code).sort())
  for (const [code, offset] of Object.entries(expected)) {
    const z = tz.REGION_TIME_ZONES[code]
    assert.equal(z.utcOffset, offset, code)
    for (const month of ['01', '07']) {
      const name = new Intl.DateTimeFormat('en-US', { timeZone: z.timeZone, timeZoneName: 'longOffset' })
        .formatToParts(new Date(`2026-${month}-15T00:00:00Z`)).find((p) => p.type === 'timeZoneName').value
      assert.equal(name, `GMT${offset}`, `${code} ${month}`)
    }
  }
  assert.deepEqual(tz.regionTimeZone({ countryCode: 'jp' }), { timeZone: 'Asia/Tokyo', utcOffset: '+09:00' })
  assert.deepEqual(tz.regionTimeZone({ country: '泰國' }), { timeZone: 'Asia/Bangkok', utcOffset: '+07:00' })
  assert.equal(tz.regionTimeZone({ countryCode: 'US' }), null)
  assert.equal(tz.regionTimeZone({}), null)
})

test('時區換算：當地鐘點 → ISO；當地「今天」依時區切日', async () => {
  assert.equal(tz.localDateTimeToIso('2026-12-19', '19:00', '+09:00'), '2026-12-19T19:00:00+09:00')
  assert.equal(tz.localDateTimeToIso('2026-12-19', '11:00:00', '+08:00'), '2026-12-19T11:00:00+08:00')
  assert.equal(Date.parse(tz.localDateTimeToIso('2026-12-19', '19:00', '+09:00')), Date.parse('2026-12-19T10:00:00Z'))
  assert.equal(Date.parse(tz.localDateTimeToIso('2026-12-19', '19:00', '+07:00')), Date.parse('2026-12-19T12:00:00Z'))
  for (const bad of [['2026-12-19', '24:00', '+08:00'], ['2026/12/19', '19:00', '+08:00'], ['2026-12-19', '19:00', '08:00'], ['2026-12-19', '7pm', '+08:00']]) {
    assert.throws(() => tz.localDateTimeToIso(...bad), RangeError, bad.join(' '))
  }
  const { taipeiToday } = await import('../src/lib/taipeiDate.ts')
  for (const iso of ['2026-11-30T15:59:59Z', '2026-11-30T16:00:00Z', '2026-12-31T16:00:00Z', '2026-06-30T23:59:59Z']) {
    assert.equal(tz.todayInTimeZone('Asia/Taipei', new Date(iso)), taipeiToday(new Date(iso)), iso)
  }
  const now = new Date('2026-11-30T15:30:00Z')
  assert.equal(tz.todayInTimeZone('Asia/Tokyo', now), '2026-12-01')
  assert.equal(tz.todayInTimeZone('Asia/Seoul', now), '2026-12-01')
  assert.equal(tz.todayInTimeZone('Asia/Taipei', now), '2026-11-30')
  assert.equal(tz.todayInTimeZone('Asia/Bangkok', now), '2026-11-30')
  assert.equal(tz.todayInTimeZone('Asia/Bangkok', new Date('2026-11-30T17:00:00Z')), '2026-12-01')
})

test('場館行事曆：開賣時間用場館所在國家的位移（高雄 +08:00；假設的日本設定 +09:00）', () => {
  const list = v.parseVenueCalendarList(fx('CalendarList-2026'), `${KAO.listUrl}?year=2026`)
  const entry = list.entries[0]
  const source = { id: 's', source_key: 'k', name: 'n', parser_type: 'venue_calendar' }
  const tw = v.venueCandidateFromDetail(fx('CalendarDetail-281'), entry, 'i', source, KAO)
  assert.ok(tw.raw_data.on_sale.length)
  for (const sale of tw.raw_data.on_sale) assert.match(sale.starts_at, /\+08:00$/)
  const jp = { ...KAO, venueKey: 'jp-test', countryCode: 'JP', cityZh: '東京' }
  assert.equal(cfg.venueTimeZone(jp), 'Asia/Tokyo')
  const jpPayload = v.venueCandidateFromDetail(fx('CalendarDetail-281'), entry, 'i', source, jp)
  assert.deepEqual(jpPayload.raw_data.on_sale.map((s) => s.starts_at), tw.raw_data.on_sale.map((s) => s.starts_at.replace('+08:00', '+09:00')))
  assert.equal(jpPayload.raw_data.venue_key, 'jp-test')
  assert.equal(jpPayload.detected_city, '東京')
})

test('ICS 與時區表一致：+8 地區標台北時區；日韓泰改當全天', () => {
  for (const r of regions.REGIONS) {
    assert.equal(usesTaipeiTimeZone({ countryCode: r.code }), tz.REGION_TIME_ZONES[r.code].utcOffset === '+08:00', r.code)
  }
  const ev = (countryCode) => ({ id: `e-${countryCode}`, idolId: 'i', title: 'x', date: '2026-12-19', time: '19:00', status: 'confirmed', source: { level: 'official', label: '官方' }, countryCode })
  for (const code of ['JP', 'KR', 'TH']) {
    const ics = buildIcs('t', [ev(code)], 'https://idolrhythm.com')
    assert.match(ics, /DTSTART;VALUE=DATE:20261219/, code)
    assert.doesNotMatch(ics, /TZID=Asia\/Taipei:20261219T190000/, code)
  }
  for (const code of ['TW', 'HK', 'MO', 'SG', 'MY', 'PH']) {
    assert.match(buildIcs('t', [ev(code)], 'https://idolrhythm.com'), /DTSTART;TZID=Asia\/Taipei:20261219T190000/, code)
  }
  assert.doesNotMatch(read('src/lib/ics/buildIcs.ts'), /new Set\(\['TW'/, 'ICS 不另外寫死一份 +8 地區清單')
})

test('沒有新的 migration；新檔案不連網、不讀環境變數', () => {
  const migrations = readdirSync(new URL('../supabase/migrations/', import.meta.url))
  assert.ok(!migrations.some((f) => /asia|venue_alias|time_zone/i.test(f)))
  for (const p of ['src/lib/timeZones.ts', 'src/lib/venueAliases.ts', 'src/lib/crawlers/venueCalendarConfig.ts']) {
    const s = read(p)
    assert.doesNotMatch(s, /\bfetch\(|process\.env|supabase/i, p)
  }
})
