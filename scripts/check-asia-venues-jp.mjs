// 亞洲場次第一批 PR 3：日本四館（東京巨蛋、K-Arena 橫濱、京瓷巨蛋大阪、LaLa arena TOKYO-BAY）。
// 執行：node scripts/check-asia-venues-jp.mjs
// 只讀程式與 fixtures（scripts/fixtures/venues-jp/，2026-11-30 從各館官網存下；已拿掉 script／style、圖片標籤與圖片網址）；
// 不連網、不連資料庫、不讀 .env。
// Dave 選的 option B：只收標題、日期／時間、場館、連結；不抓詳情頁、不收圖片或內文。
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
const jp = await import('../src/lib/crawlers/venueCalendarJp.ts')
const cfg = await import('../src/lib/crawlers/venueCalendarConfig.ts')
const { runVenueCalendarFetcher } = await import('../src/lib/crawlers/runVenueCalendarFetcher.ts')
const { venueCalendarCountryCode, venueCalendarFields } = await import('../src/lib/autoPublish/venueCalendarFields.ts')
const { runAutoPublish } = await import('../src/lib/autoPublish/runAutoPublish.ts')
const { touchedFromPayload } = await import('../src/lib/crawlers/touchedCandidate.ts')
const { canonicalCityKey, canonicalVenueKey, isSameShow } = await import('../src/lib/autoPublish/sameShow.ts')
const { lookupVenue } = await import('../src/lib/venueAliases.ts')
const { computeSourceHash } = await import('../src/lib/crawlers/sourceHash.ts')

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const fx = (n) => read(`scripts/fixtures/venues-jp/${n}.html`)
const C = cfg.VENUE_CALENDARS
const TODAY = '2026-11-30'
const JP_KEYS = ['tokyo-dome', 'k-arena-yokohama', 'kyocera-dome-osaka', 'lala-arena-tokyo-bay']

// 本機的藝人名單子集（模擬資料庫 idols）
const IDOLS = [['stray-kids', 'Stray Kids'], ['enhypen', 'ENHYPEN'], ['bigbang', 'BIGBANG'], ['txt', 'TOMORROW X TOGETHER', ['TXT']],
  ['le-sserafim', 'LE SSERAFIM'], ['nct', 'NCT', ['NCT DREAM']], ['nct-dream', 'NCT DREAM'], ['2ne1', '2NE1'], ['illit', 'ILLIT'], ['twice', 'TWICE']]
  .map(([slug, name, alt_names = []]) => ({ id: slug, slug, name, alt_names }))
const SOURCE = (c) => ({ id: `cs-${c.venueKey}`, source_key: c.sourceKey, name: `${c.venue.zh}官方行事曆`, parser_type: 'venue_calendar' })

const FIXTURES = {
  'tokyo-dome': ['tokyo-dome-2026-11', 'tokyo-dome-2026-12', 'tokyo-dome-2027-01'],
  'k-arena-yokohama': ['k-arena-2026-11', 'k-arena-2026-12', 'k-arena-2027-01'],
  'kyocera-dome-osaka': ['kyocera-2026-11', 'kyocera-2026-12', 'kyocera-2027-01'],
  'lala-arena-tokyo-bay': ['lala-event'],
}
function listAll(key, today = TODAY) {
  const c = C[key], p = v.VENUE_CALENDAR_PARSERS[c.parserId]
  const urls = p.listPageUrls(c, today)
  const lists = FIXTURES[key].map((f, i) => p.parseList(fx(f), urls[i], c))
  return { c, p, urls, lists, entries: lists.flatMap((l) => l.entries) }
}
const eligible = (key, today = TODAY) => {
  const { c, entries } = listAll(key, today)
  return v.selectVenueEntries(entries, IDOLS, today, c.categories).eligible.map(({ entry, idol }) => [idol.id, entry.dateStart, entry.showTime ?? null])
}

// 用真的頁面做「沒有場次的月份」：拿掉活動、把月份改成要的那個月（模擬官網空月份）
function emptyMonth(key, year, month) {
  if (key === 'tokyo-dome') {
    return fx('tokyo-dome-2027-10').replace(/<ul class="m-link-event">[\s\S]*?<\/ul>/, '<ul class="m-link-event"></ul>')
      .replace('<option value="2027-10" selected>', '<option value="2027-10">')
      .replace(`<option value="${year}-${String(month).padStart(2, '0')}">`, `<option value="${year}-${String(month).padStart(2, '0')}" selected>`)
  }
  if (key === 'k-arena-yokohama') {
    return fx('k-arena-2027-10').replace(/<li class="schedule-list-item">[\s\S]*?<\/li>/g, '')
      .replaceAll('active" data-year="2027" data-month="10"', `active" data-year="${year}" data-month="${month}"`)
  }
  // 官網 2027-10 本來就沒有場次；把「目前月份」改成要的那個月
  return fx('kyocera-2027-10').replace(/(<li class="now">\s*<p class="year">)2027年(<\/p>\s*<p class="month">)10月/g, `$1${year}年$2${month}月`)
}

// ── 1. 設定 ──────────────────────────────────────────────────────────────────
test('四館設定：國家 JP、時區 +09:00、城市繁中（LaLa＝船橋）、官網網址、只讀列表', () => {
  const want = {
    'tokyo-dome': ['tokyo-dome-venue-calendar', 'https://www.tokyo-dome.co.jp/dome/event', '東京', '東京巨蛋'],
    'k-arena-yokohama': ['k-arena-yokohama-venue-calendar', 'https://k-arena.com/schedule/', '橫濱', 'K-Arena 橫濱'],
    'kyocera-dome-osaka': ['kyocera-dome-osaka-venue-calendar', 'https://www.kyoceradome-osaka.jp/schedule/', '大阪', '京瓷巨蛋大阪'],
    'lala-arena-tokyo-bay': ['lala-arena-tokyo-bay-venue-calendar', 'https://lalaarenatokyo-bay.com/event/', '船橋', 'LaLa arena TOKYO-BAY'],
  }
  for (const [key, [sourceKey, listUrl, city, zh]] of Object.entries(want)) {
    const c = C[key]
    assert.deepEqual([c.sourceKey, c.listUrl, c.cityZh, c.venue.zh, c.countryCode], [sourceKey, listUrl, city, zh, 'JP'], key)
    assert.equal(cfg.venueUtcOffset(c), '+09:00')
    assert.equal(cfg.venueTimeZone(c), 'Asia/Tokyo')
    assert.equal(canonicalCityKey(c.cityZh), c.cityZh)
    const p = v.VENUE_CALENDAR_PARSERS[c.parserId]
    assert.equal(p.parseDetail, undefined, `${key} 不抓詳情頁`)
    assert.equal(typeof p.fromListEntry, 'function')
    assert.equal(lookupVenue(c.venue.zh)?.countryCode, 'JP', key)
    assert.ok(canonicalVenueKey(c.venue.ja).startsWith('venue:'), key)
  }
  assert.equal(lookupVenue('ららアリーナ 東京ベイ')?.city, '船橋')
})

test('列表頁網址：每月一頁往後 6 個月（官網本身的月份參數）；LaLa 一頁；日本時間切日', () => {
  assert.deepEqual(listAll('tokyo-dome').urls.map((u) => new URL(u).search), ['2026-11', '2026-12', '2027-01', '2027-02', '2027-03', '2027-04'].map((m) => `?date=${m}-01`))
  assert.deepEqual(listAll('k-arena-yokohama').urls.slice(0, 3).map((u) => new URL(u).search), ['?y=2026&m=11', '?y=2026&m=12', '?y=2027&m=1'])
  assert.deepEqual(listAll('kyocera-dome-osaka').urls.slice(0, 3).map((u) => new URL(u).search), ['?yearId=2026&monthId=11', '?yearId=2026&monthId=12', '?yearId=2027&monthId=1'])
  assert.deepEqual(listAll('lala-arena-tokyo-bay').urls, ['https://lalaarenatokyo-bay.com/event/'])
  // 京瓷的網址不帶 &cat=（帶了官網會 301 轉址，而抓取不跟隨轉址）
  for (const u of listAll('kyocera-dome-osaka').urls) assert.doesNotMatch(u, /cat=/)
  for (const key of ['tokyo-dome', 'k-arena-yokohama', 'kyocera-dome-osaka']) assert.equal(v.VENUE_CALENDAR_PARSERS[C[key].parserId].listPageDelayMs, 1000)
})

// ── 2. 各館列表 ──────────────────────────────────────────────────────────────
test('東京巨蛋：日期（年份取自月份選單）、分類、開演時間；連結＝東京巨蛋該月行程頁＋日期片段（不收外站連結）', () => {
  const { lists, entries } = listAll('tokyo-dome')
  assert.deepEqual(lists.map((l) => [l.fetched, l.entries.length]), [[15, 15], [17, 17], [17, 17]])
  const enhypen = entries.find((e) => /ENHYPEN/.test(e.title))
  assert.deepEqual({ ...enhypen }, {
    detailId: '2026-12-01', sourceUrl: 'https://www.tokyo-dome.co.jp/dome/event?date=2026-12-01#2026-12-01',
    pageUrl: 'https://www.tokyo-dome.co.jp/dome/event?date=2026-12-01', title: "ENHYPEN WORLD TOUR 'BLOOD SAGA' IN JAPAN",
    category: 'コンサート', dateStart: '2026-12-01', dateEnd: '2026-12-01', showTime: '18:30',
  })
  for (const e of entries) assert.match(e.sourceUrl, /^https:\/\/www\.tokyo-dome\.co\.jp\/dome\/event\?date=20\d{2}-\d{2}-01#20\d{2}-\d{2}-\d{2}(?:-\d+)?$/)
  // 「開始 ①12:00 ②19:00」一天兩場 → 不填時間
  assert.equal(entries.find((e) => e.dateStart === '2026-11-12').showTime, undefined)
  assert.deepEqual(eligible('tokyo-dome'), [
    ['enhypen', '2026-12-01', '18:30'], ['enhypen', '2026-12-02', '16:00'],
    ['bigbang', '2026-12-13', '17:00'], ['bigbang', '2026-12-14', '18:00'], ['bigbang', '2026-12-15', '18:00'],
    ['txt', '2027-01-07', '18:00'], ['txt', '2027-01-08', '18:00'],
  ])
  // 官網忽略月份參數、回了別的月 → 丟錯（不把別月當這個月）
  assert.throws(() => jp.parseTokyoDomeList(fx('tokyo-dome-2026-12'), 'https://www.tokyo-dome.co.jp/dome/event?date=2027-02-01', C['tokyo-dome']), /版型/)
})

test('K-Arena 橫濱：完整日期、表演者、OPEN/START；只收該月；沒有連結的「企業利用」不收', () => {
  const { lists, entries } = listAll('k-arena-yokohama')
  assert.deepEqual(lists.map((l) => [l.fetched, l.entries.length]), [[14, 14], [15, 14], [9, 9]])
  const yonezu = entries.find((e) => e.detailId === '20261111-1')
  assert.deepEqual([yonezu.sourceUrl, yonezu.title, yonezu.performer, yonezu.showTime], ['https://k-arena.com/schedule/20261111-1/', '米津玄師 2026 TOUR / GHOST', '米津玄師', '18:30'])
  assert.ok(!entries.some((e) => e.title === '企業利用'))
  // 多組合音樂祭：比對和其他館一樣只看開頭的名字（保守）；表演者欄開頭是 INI（不在名單）→ 不收
  const fest = entries.filter((e) => e.dateStart === '2026-11-22')
  assert.equal(fest[0].performer, 'INI / NCT DREAM / XngHan&Xoul / Da-iCE / ROIROM')
  assert.deepEqual(v.selectVenueEntries(fest, IDOLS, '2026-11-01', C['k-arena-yokohama'].categories).eligible, [])
  // 表演者欄開頭是 NCT DREAM → 對到子團 NCT DREAM（不算成 NCT）
  const unit = v.selectVenueEntries([{ ...fest[0], performer: 'NCT DREAM / INI' }], IDOLS, '2026-11-01', C['k-arena-yokohama'].categories)
  assert.deepEqual(unit.eligible.map(({ idol }) => idol.id), ['nct-dream'])
  assert.deepEqual(eligible('k-arena-yokohama'), [])
  // 官網忽略 ?y=&m=、回了 11 月 → 比對月份切換列目前選取的那格，丟錯
  assert.throws(() => jp.parseKArenaList(fx('k-arena-2026-11'), 'https://k-arena.com/schedule/?y=2026&m=12', C['k-arena-yokohama']), /要 2026-12 卻回了 2026-11/)
  // 某個月只有沒有連結的「企業利用」→ 合法的 0 筆，不丟錯（不拖累其他月份）
  const corpOnly = fx('k-arena-2026-12').replace(/<li class="schedule-list-item">[\s\S]*?<\/li>/g, (li) => (li.includes('企業利用') ? li : ''))
  assert.ok(corpOnly.includes('企業利用'))
  const corp = jp.parseKArenaList(corpOnly, 'https://k-arena.com/schedule/?y=2026&m=12', C['k-arena-yokohama'])
  assert.deepEqual([corp.fetched, corp.entries.length], [1, 0])
})

test('京瓷巨蛋大阪：日期取自官網錨點 id、表演者、開始時間；連結＝該月行程頁＋錨點', () => {
  const { lists, entries } = listAll('kyocera-dome-osaka')
  assert.deepEqual(lists.map((l) => [l.fetched, l.entries.length]), [[18, 18], [11, 11], [16, 16]])
  const ls = entries.find((e) => e.dateStart === '2026-12-19')
  assert.deepEqual([ls.sourceUrl, ls.performer, ls.category, ls.showTime], ['https://www.kyoceradome-osaka.jp/schedule/?yearId=2026&monthId=12#event2026-12-19', 'LE SSERAFIM', 'コンサート', '17:00'])
  // 社會人野球「開始時間：10:00～、14:00～、18:00～」→ 不填時間
  assert.equal(entries.find((e) => e.dateStart === '2026-11-01').showTime, undefined)
  assert.deepEqual(eligible('kyocera-dome-osaka'), [
    ['le-sserafim', '2026-12-19', '17:00'], ['le-sserafim', '2026-12-20', '16:00'],
    ['txt', '2027-01-30', '17:00'], ['txt', '2027-01-31', '16:00'],
  ])
  assert.equal(jp.parseKyoceraDomeList(fx('kyocera-2027-10'), 'https://www.kyoceradome-osaka.jp/schedule/?yearId=2027&monthId=10', C['kyocera-dome-osaka']).entries.length, 0)
  // 官網忽略 yearId／monthId、回了別月 → 比對「目前月份」，丟錯（空月份也擋得住）
  assert.throws(() => jp.parseKyoceraDomeList(fx('kyocera-2026-11'), 'https://www.kyoceradome-osaka.jp/schedule/?yearId=2026&monthId=12', C['kyocera-dome-osaka']), /要 2026-12 卻回了 2026-11/)
  assert.throws(() => jp.parseKyoceraDomeList(fx('kyocera-2027-10'), 'https://www.kyoceradome-osaka.jp/schedule/?yearId=2027&monthId=11', C['kyocera-dome-osaka']), /要 2027-11 卻回了 2027-10/)
  // 同一天兩筆 → 片段加序號，連結與 source_hash 都不同
  const html = fx('kyocera-2026-12')
  const box = /<section class="event-box " id="event2026-12-19">[\s\S]*?<\/section>/.exec(html)[0]
  const twice = jp.parseKyoceraDomeList(html.replace(box, box + box.replace('LE SSERAFIM', 'TWICE')), 'https://www.kyoceradome-osaka.jp/schedule/?yearId=2026&monthId=12', C['kyocera-dome-osaka'])
  const same = twice.entries.filter((e) => e.dateStart === '2026-12-19')
  assert.deepEqual(same.map((e) => [e.detailId, e.performer]), [['event2026-12-19', 'LE SSERAFIM'], ['event2026-12-19-2', 'TWICE']])
  assert.notEqual(computeSourceHash({ sourceUrl: same[0].sourceUrl }), computeSourceHash({ sourceUrl: same[1].sourceUrl }))
})

test('LaLa arena TOKYO-BAY：卡片只有「月.日」→ 年份取自所在容器對應的月份頁籤（跨年正確）；只收 ENTERTAINMENT', () => {
  const { lists, entries } = listAll('lala-arena-tokyo-bay')
  assert.deepEqual([lists[0].fetched, entries.length], [56, 56])
  assert.deepEqual([entries[0].dateStart, entries.at(-1).dateStart], ['2026-12-05', '2027-12-05'])
  assert.equal(entries.find((e) => e.detailId === '3099').dateStart, '2026-12-08')
  assert.ok(entries.some((e) => e.dateStart === '2027-01-03'))
  for (const e of entries) assert.match(e.sourceUrl, /^https:\/\/lalaarenatokyo-bay\.com\/event\/\d+\/$/)
  const sel = eligible('lala-arena-tokyo-bay')
  assert.deepEqual(sel.filter(([id]) => id === '2ne1'), [['2ne1', '2026-12-08', '19:00'], ['2ne1', '2026-12-09', '19:00']])
  assert.ok(sel.some(([id]) => id === 'illit'))
  // 一天兩場（開演 12:30 開演 17:30）→ 不填時間
  assert.equal(jp.jpShowTime('開演 12:30 開演 17:30'), undefined)
  assert.equal(jp.jpShowTime('開場 17:30 / 開演 19:00'), '19:00')
  assert.equal(jp.jpShowTime('OPEN 15:30 / START 17:00'), '17:00')
  // 販售／受付時間不是開演；RESTART 不算 START
  assert.equal(jp.jpShowTime('グッズ販売開始 10:00'), undefined)
  assert.equal(jp.jpShowTime('受付開始 9:00 開演 18:00'), '18:00')
  assert.equal(jp.jpShowTime('RESTART 20:00'), undefined)
  assert.equal(jp.jpShowTime('受付開始時間 10:00'), undefined)
  assert.equal(jp.jpShowTime('開始時間：18:30～'), '18:30')
  assert.equal(jp.jpShowTime('開始 18:00'), '18:00')
  // 年份取自卡片所在容器對應的頁籤：相鄰兩張卡片跨 12 個月（2026-12 → 2027-12）也不會算錯年
  const card = (n) => `<div class="p-event__box"><a class="p-eventbox__link" href="https://lalaarenatokyo-bay.com/event/${n}/"></a><a class="c-category__link">ENTERTAINMENT</a><p class="p-eventbox__date">12.5</p><p class="p-eventbox__title">TWICE ${n}</p></div>`
  const tabs = '<div class="p-tabarea__tab" data-target="cards1"><span class="c-tab__year">2026</span><span class="c-tab__month">12</span></div><div class="p-tabarea__tab" data-target="cards2"><span class="c-tab__year">2027</span><span class="c-tab__month">12</span></div><div class="p-tabarea__tab" data-target="cards3"><span class="c-tab__year">2027</span><span class="c-tab__month">01</span></div>'
  const far = jp.parseLalaArenaList(`${tabs}<div id="cards1" class="p-cards">${card(1)}</div><div id="cards2" class="p-cards">${card(2)}</div><div id="cards3" class="p-cards">${card(3)}</div>`, C['lala-arena-tokyo-bay'].listUrl, C['lala-arena-tokyo-bay'])
  // 第 3 張寫 12.5 卻放在 2027-01 的容器 → 月份不符，不猜
  assert.deepEqual(far.entries.map((e) => [e.detailId, e.dateStart]), [['1', '2026-12-05'], ['2', '2027-12-05']])
})

test('連結一律同站 https、在本館節目頁路徑底下；版型改掉丟錯、合法空月不丟錯', () => {
  const ka = `<ul><li class="schedule__date-select-list-item"></li></ul><ul><li class="schedule-list-item"><p class="schedule-list-item__date">2026.12.20.Sun.</p><a class="schedule-list-item__link" href="https://evil.example.com/schedule/20261220-1/"><h2 class="schedule-list-item__title">TWICE</h2></a></li></ul>`
  assert.throws(() => jp.parseKArenaList(ka, C['k-arena-yokohama'].listUrl, C['k-arena-yokohama']), /解析不出來/)
  assert.equal(jp.parseKArenaList(ka.replace('https://evil.example.com', 'https://k-arena.com'), C['k-arena-yokohama'].listUrl, C['k-arena-yokohama']).entries.length, 1)
  assert.throws(() => jp.parseKArenaList(ka.replace('https://evil.example.com/schedule/', 'https://k-arena.com/news/'), C['k-arena-yokohama'].listUrl, C['k-arena-yokohama']), /解析不出來/)
  const lala = fx('lala-event').replaceAll('https://lalaarenatokyo-bay.com/event/', 'https://lalaarenatokyo-bay.com/other/')
  assert.throws(() => jp.parseLalaArenaList(lala, C['lala-arena-tokyo-bay'].listUrl, C['lala-arena-tokyo-bay']), /解析不出來/)
  for (const [fn, c] of [[jp.parseTokyoDomeList, C['tokyo-dome']], [jp.parseKArenaList, C['k-arena-yokohama']], [jp.parseKyoceraDomeList, C['kyocera-dome-osaka']], [jp.parseLalaArenaList, C['lala-arena-tokyo-bay']]]) {
    assert.throws(() => fn('<html>改版了</html>', c.listUrl, c), /版型/, c.venueKey)
  }
  assert.equal(jp.parseTokyoDomeList(emptyMonth('tokyo-dome', 2027, 2), 'https://www.tokyo-dome.co.jp/dome/event?date=2027-02-01', C['tokyo-dome']).entries.length, 0)
  assert.equal(jp.parseKArenaList(emptyMonth('k-arena-yokohama', 2027, 2), 'https://k-arena.com/schedule/?y=2027&m=2', C['k-arena-yokohama']).entries.length, 0)
  assert.equal(jp.parseKyoceraDomeList(emptyMonth('kyocera-dome-osaka', 2027, 2), 'https://www.kyoceradome-osaka.jp/schedule/?yearId=2027&monthId=2', C['kyocera-dome-osaka']).entries.length, 0)
})

test('取消／延期：日文「公演中止」「延期」與括號寫法都改成 cancelled、不收', () => {
  const ka = (title) => `<ul><li class="schedule__date-select-list-item"></li></ul><ul><li class="schedule-list-item"><p class="schedule-list-item__date">2026.12.20.Sun.</p><a class="schedule-list-item__link" href="https://k-arena.com/schedule/20261220-1/"><h2 class="schedule-list-item__title">${title}</h2><p class="schedule-list-item__artist">TWICE</p></a></li></ul>`
  for (const title of ['【公演中止】TWICE LIVE', 'TWICE LIVE 公演延期となりました', '(中止)TWICE LIVE', '【中止】TWICE LIVE',
    '【公演延期】TWICE LIVE', '【開催延期】TWICE LIVE', '＜公演中止＞TWICE LIVE', 'TWICE LIVE 公演見合わせ', 'TWICE LIVE ※延期']) {
    const [e] = jp.parseKArenaList(ka(title), C['k-arena-yokohama'].listUrl, C['k-arena-yokohama']).entries
    assert.equal(e.category, 'cancelled', title)
    assert.equal(v.selectVenueEntries([e], IDOLS, TODAY, C['k-arena-yokohama'].categories).eligible.length, 0)
  }
  const [ok] = jp.parseKArenaList(ka('TWICE LIVE'), C['k-arena-yokohama'].listUrl, C['k-arena-yokohama']).entries
  assert.equal(ok.category, 'live')
})

// ── 3. 候選內容 ──────────────────────────────────────────────────────────────
test('候選：只放標題、日期／時間、場館、連結；country_code JP；開演時間是日本時間（+09:00）；沒有圖片或內文', () => {
  for (const key of JP_KEYS) {
    const { c, p, entries } = listAll(key)
    for (const e of entries) {
      const cand = p.fromListEntry(e, 'idol-x', SOURCE(c), c)
      assert.equal(cand.raw_data.country_code, 'JP')
      assert.equal(cand.detected_city, c.cityZh)
      assert.equal(cand.detected_venue_name, c.venue.zh)
      assert.equal(cand.source_url, e.sourceUrl)
      assert.doesNotMatch(JSON.stringify(cand), /<img|\.jpe?g|\.png|\.webp|<p>|<div|お問い合わせ|TEL|入場料|円/i, `${key} ${e.detailId}`)
      assert.deepEqual(cand.raw_content.split('\n').map((l) => l.split(':')[0]).filter((k) => !['Dates', 'Time', 'Category', 'Venue', 'City', 'Address', 'Title', 'Link'].includes(k)), [])
      if (e.showTime) assert.equal(cand.raw_data.starts_at, `${e.dateStart}T${e.showTime}:00+09:00`)
    }
  }
  // 18:30 日本時間＝台北 17:30
  const { c, p, entries } = listAll('tokyo-dome')
  const enhypen = p.fromListEntry(entries.find((e) => e.dateStart === '2026-12-01'), 'enhypen', SOURCE(c), c)
  assert.equal(new Date(enhypen.raw_data.starts_at).toISOString(), '2026-12-01T09:30:00.000Z')
  // 每筆 source_hash 都不同（資料庫唯一索引；片段保留在雜湊裡）
  for (const key of JP_KEYS) {
    const { entries: es } = listAll(key)
    assert.equal(new Set(es.map((e) => computeSourceHash({ sourceUrl: e.sourceUrl }))).size, es.length, key)
  }
})

// ── 4. 執行器 ────────────────────────────────────────────────────────────────
function fakeSupabase(row) {
  const writes = []
  return {
    writes,
    from(table) {
      const result = () => {
        if (table === 'crawler_sources') return { data: row, error: null }
        if (table === 'idols') return { data: IDOLS, error: null }
        if (table === 'events') return { data: [], error: null }
        return { data: null, error: null }
      }
      const q = {
        select: () => q, eq: () => q, order: () => q, limit: () => q,
        maybeSingle: async () => result(), single: async () => result(),
        then: (resolve, reject) => Promise.resolve(result()).then(resolve, reject),
        insert: (payload) => { writes.push([table, 'insert', payload]); return q },
        update: (payload) => { writes.push([table, 'update', payload]); return { eq: () => ({ select: async () => ({ data: [{}], error: null }) }) } },
      }
      return q
    },
  }
}

async function dryRun(t, key, now) {
  t.mock.timers.enable({ apis: ['Date'], now })
  const c = C[key]
  const p = v.VENUE_CALENDAR_PARSERS[c.parserId]
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tokyo' }).format(now)
  const urls = p.listPageUrls(c, today)
  // 每個網址依它要的月份配 fixture；沒有存檔的月份用「空月份」頁
  const [y0, m0] = today.split('-').map(Number)
  const pages = new Map(urls.map((u, i) => {
    if (key === 'lala-arena-tokyo-bay') return [u, fx(FIXTURES[key][0])]
    const year = y0 + Math.floor((m0 - 1 + i) / 12), month = (m0 - 1 + i) % 12 + 1
    const file = FIXTURES[key].find((f) => f.endsWith(`${year}-${String(month).padStart(2, '0')}`))
    return [u, file ? fx(file) : emptyMonth(key, year, month)]
  }))
  const fetched = []
  const fetchMock = t.mock.method(globalThis, 'fetch', async (url, init) => {
    fetched.push(String(url))
    assert.equal(init.redirect, 'error')
    assert.match(init.headers['User-Agent'], /idolrhythm-bot/)
    if (!pages.has(String(url))) throw new Error(`不該抓：${url}`)
    return new Response(pages.get(String(url)), { status: 200 })
  })
  const row = { id: '', source_key: c.sourceKey, name: c.venue.zh, parser_type: 'venue_calendar', source_url: c.listUrl, source_type: 'official_website', config: { venueKey: c.venueKey }, is_active: true, idol_id: null }
  const sb = fakeSupabase(row)
  const r = await runVenueCalendarFetcher(sb, { sourceKey: c.sourceKey, dryRun: true })
  fetchMock.mock.restore()
  t.mock.timers.reset()
  return { r, fetched, urls, writes: sb.writes }
}

test('執行器（dry-run）：只抓列表頁、不抓詳情頁；不寫資料庫；只收名單內藝人', { timeout: 60_000 }, async (t) => {
  const want = {
    'tokyo-dome': ['enhypen', 'enhypen', 'bigbang', 'bigbang', 'bigbang', 'txt', 'txt'],
    'k-arena-yokohama': [],
    'kyocera-dome-osaka': ['le-sserafim', 'le-sserafim', 'txt', 'txt'],
    'lala-arena-tokyo-bay': null,
  }
  for (const key of JP_KEYS) {
    const { r, fetched, urls, writes } = await dryRun(t, key, new Date('2026-11-30T03:00:00Z'))
    assert.equal(r.status, 200, `${key}: ${r.errors.join('\n')}`)
    assert.deepEqual(fetched, urls, `${key} 只抓列表頁`)
    assert.deepEqual(writes, [], `${key} dry-run 不寫資料庫`)
    if (want[key]) assert.equal(r.wouldInsertList.length, want[key].length, key)
    // 候選連結＝列表上本館自己的網址（東京巨蛋／京瓷是月份頁＋片段；K-Arena／LaLa 是活動頁，但不去抓）
    for (const x of r.wouldInsertList) assert.ok(x.sourceUrl.startsWith(C[key].listUrl), `${key} ${x.sourceUrl}`)
  }
})

test('執行器：「今天」用日本時間切日（台北 12/1 00:30 前、日本已是 12/1 → 從 12 月開始抓、11 月不再抓）', { timeout: 60_000 }, async (t) => {
  // 2026-11-30 15:30 UTC＝日本 12/1 00:30＝台北 11/30 23:30
  const { r, fetched } = await dryRun(t, 'kyocera-dome-osaka', new Date('2026-11-30T15:30:00Z'))
  assert.equal(r.status, 200, r.errors.join('\n'))
  assert.equal(new URL(fetched[0]).search, '?yearId=2026&monthId=12')
})

// ── 5. 自動上架 ──────────────────────────────────────────────────────────────
test('自動上架：國家＝日本（JP）、城市＝船橋、開演時間保留；官方來源＋名單藝人＋無重複 → 自動上架', async () => {
  const c = C['lala-arena-tokyo-bay']
  const { p, entries } = listAll('lala-arena-tokyo-bay')
  const e = entries.find((x) => x.detailId === '3099')
  const cs = { id: 'cs-lala', source_key: c.sourceKey, name: 'LaLa arena 官方行事曆', parser_type: 'venue_calendar', source_type: 'official_website', source_url: c.listUrl }
  const payload = p.fromListEntry(e, '2ne1', cs, c)
  assert.equal(venueCalendarCountryCode(payload, 'venue_calendar'), 'JP')
  const candidate = { id: 'c1', review_status: 'pending', ai_confidence: null, approved_event_id: null, created_at: '2026-11-30T01:00:00Z', location_name_zh: null, detected_event_sub_type: null, ...payload }
  assert.equal(venueCalendarFields(candidate, 'venue_calendar').time, '19:00')
  const NOW = new Date('2026-11-30T01:00:00Z')
  const calls = []
  const impl = {
    readAutoPublishEnabled: async () => ({ enabled: true }),
    loadContext: async () => ({ candidates: [candidate], ctx: { now: NOW, idols: [{ id: '2ne1', name: '2NE1', is_active: true }], crawlerSources: [cs], events: [], eventSources: [] }, idolNames: new Map([['2ne1', '2NE1']]) }),
    getEvent: async () => null, insertDraftEvent: async () => ({ id: 'new-1' }), linkCandidate: async () => ({ updated: 1 }), hasEventSourceUrl: async () => false,
    insertEventSource: async () => ({ ok: true }), insertTicketSale: async () => ({ ok: true }), publishEvent: async () => ({ updated: 1 }),
    fillEventLocation: async () => ({ updated: 1 }), markCandidateApproved: async () => ({ updated: 1 }), parkCandidate: async () => ({ updated: 1 }),
  }
  const store = Object.fromEntries(Object.entries(impl).map(([name, fn]) => [name, async (...args) => { calls.push({ name, args: structuredClone(args) }); return fn(...args) }]))
  await runAutoPublish(store, { touched: [touchedFromPayload('c1', 'cs-lala', 'inserted', {})], now: NOW })
  const [[row]] = calls.filter((x) => x.name === 'insertDraftEvent').map((x) => x.args)
  assert.deepEqual([row.country_code, row.country, row.city, row.venue_name, row.time, row.time_status, row.date],
    ['JP', '日本', '船橋', 'LaLa arena TOKYO-BAY', '19:00', 'announced', '2026-12-08'])
  assert.equal(row.trust_level, 'official')
  assert.ok(calls.some((x) => x.name === 'publishEvent'))
})

test('同一場比對：日／英／中寫法都視為同場館', () => {
  const base = { idolId: 'i', date: '2026-12-19' }
  assert.ok(isSameShow({ ...base, venue: '京セラドーム大阪' }, { ...base, venue: 'Kyocera Dome Osaka' }))
  assert.ok(isSameShow({ ...base, venue: '東京ドーム' }, { ...base, venue: '東京巨蛋' }))
  assert.ok(isSameShow({ ...base, venue: 'Kアリーナ横浜' }, { ...base, venue: 'K-Arena Yokohama' }))
  assert.ok(isSameShow({ ...base, venue: 'ららアリーナ 東京ベイ' }, { ...base, venue: 'LaLa arena TOKYO-BAY' }))
})

test('高雄巨蛋與台灣四館不受影響；沒有新的 migration；新檔案不讀環境變數、不碰資料庫、不呼叫站內 API', () => {
  assert.equal(v.VENUE_CALENDAR_PARSERS.kaoarena.parseDetail.length >= 1, true)
  for (const key of ['tmc', 'zepp-new-taipei', 'kpmc', 'taipei-arena']) assert.equal(C[key].countryCode, 'TW')
  const migrations = readdirSync(new URL('../supabase/migrations/', import.meta.url))
  assert.ok(!migrations.some((f) => /asia|tokyo|kyocera|lala|k_arena|venues_jp/i.test(f)))
  const s = read('src/lib/crawlers/venueCalendarJp.ts')
  assert.doesNotMatch(s, /\bfetch\(|process\.env|supabase|admin-ajax|wp-json|\/api\/|views\/ajax|eval\(|new Function/i)
})
