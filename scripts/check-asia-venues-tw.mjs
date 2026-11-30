// 亞洲場次第一批 PR 2：台灣四館（北流、Zepp New Taipei、高流、臺北小巨蛋）。
// 執行：node scripts/check-asia-venues-tw.mjs
// 只讀程式與 fixtures（scripts/fixtures/venues-tw/，2026-11-30 從各館官網存下；已拿掉 script／style 與圖片標籤、圖片網址，
// 高流只留活動資料那一行；zepp-newtaipei-2027-06-empty.html 是官網真的沒有場次的月份，
// zepp-newtaipei-empty.html 是 2027-01 頁拿掉卡片）；
// 不連網、不連資料庫、不讀 .env。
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
const tw = await import('../src/lib/crawlers/venueCalendarTw.ts')
const cfg = await import('../src/lib/crawlers/venueCalendarConfig.ts')
const { runVenueCalendarFetcher } = await import('../src/lib/crawlers/runVenueCalendarFetcher.ts')
const { venueCalendarCountryCode, venueCalendarFields } = await import('../src/lib/autoPublish/venueCalendarFields.ts')
const { runAutoPublish } = await import('../src/lib/autoPublish/runAutoPublish.ts')
const { touchedFromPayload } = await import('../src/lib/crawlers/touchedCandidate.ts')
const { canonicalVenueKey, isSameShow } = await import('../src/lib/autoPublish/sameShow.ts')
const { lookupVenue } = await import('../src/lib/venueAliases.ts')

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')
const fx = (n) => read(`scripts/fixtures/venues-tw/${n}.html`)
const C = cfg.VENUE_CALENDARS
const TODAY = '2026-11-30'

// 本機的藝人名單子集（模擬資料庫 idols；只有名單內的藝人會被收）
const IDOLS = [['teen-top', 'TEEN TOP'], ['artms', 'ARTMS'], ['kard', 'KARD'], ['doh-kyung-soo', 'D.O.', ['DOH KYUNG SOO', '都敬秀']],
  ['akmu', 'AKMU'], ['exo', 'EXO'], ['twice', 'TWICE']]
  .map(([slug, name, alt_names = []]) => ({ id: slug, slug, name, alt_names }))
const SOURCE = (c) => ({ id: `cs-${c.venueKey}`, source_key: c.sourceKey, name: `${c.venue.zh}官方行事曆`, parser_type: 'venue_calendar' })

const FIXTURES = {
  tmc: ['tmc-show-p1', 'tmc-show-p2', 'tmc-show-p3'],
  'zepp-new-taipei': ['zepp-newtaipei-2026-11', 'zepp-newtaipei-2026-12', 'zepp-newtaipei-2027-01', 'zepp-newtaipei-empty'],
  kpmc: ['kpmc-program'],
  'taipei-arena': ['taipei-arena-public-events'],
}
function listAll(key) {
  const c = C[key], p = v.VENUE_CALENDAR_PARSERS[c.parserId]
  const urls = p.listPageUrls(c, TODAY)
  const lists = FIXTURES[key].map((f, i) => p.parseList(fx(f), urls[i], c))
  return { c, p, urls, lists, entries: lists.flatMap((l) => l.entries) }
}

// ── 1. 設定 ──────────────────────────────────────────────────────────────────
test('四館設定：國家 TW、城市繁中（Zepp＝新北）、官網網址、只讀列表（沒有 parseDetail）', () => {
  const want = {
    tmc: ['tmc-venue-calendar', 'https://www.tmc.taipei/tw/blog/show', '台北', '臺北流行音樂中心'],
    'zepp-new-taipei': ['zepp-new-taipei-venue-calendar', 'https://www.zepp.co.jp/hall/newtaipei/schedule/', '新北', 'Zepp New Taipei'],
    kpmc: ['kpmc-venue-calendar', 'https://kpmc.com.tw/program/', '高雄', '高雄流行音樂中心'],
    'taipei-arena': ['taipei-arena-venue-calendar', 'https://www.arena.taipei/News_Photo.aspx?n=2E1489AFE4B1BEA1&sms=F9A95D3F5A5C2C68', '台北', '臺北小巨蛋'],
  }
  for (const [key, [sourceKey, listUrl, city, zh]] of Object.entries(want)) {
    const c = C[key]
    assert.deepEqual([c.sourceKey, c.listUrl, c.cityZh, c.venue.zh, c.countryCode], [sourceKey, listUrl, city, zh, 'TW'], key)
    assert.equal(cfg.venueUtcOffset(c), '+08:00')
    const p = v.VENUE_CALENDAR_PARSERS[c.parserId]
    assert.equal(p.parseDetail, undefined, `${key} 不抓詳情頁`)
    assert.equal(typeof p.fromListEntry, 'function')
    // 場館別名表認得這館（同一場比對用）
    assert.ok(canonicalVenueKey(c.venue.zh).startsWith('venue:'), key)
  }
  // Zepp：只抓 zepp.co.jp 的場館頁，不抓宏匯商場網站
  assert.doesNotMatch(JSON.stringify(C['zepp-new-taipei']), /hhmall|宏匯廣場|honhui/i)
  assert.equal(lookupVenue('Zepp New Taipei')?.city, '新北')
})

// ── 2. 各館列表 ──────────────────────────────────────────────────────────────
test('北流：3 頁列表（filter 參數）、卡片標題／分類／日期／廳別、同站連結', () => {
  const { urls, lists, entries } = listAll('tmc')
  assert.equal(urls[0], 'https://www.tmc.taipei/tw/blog/show')
  assert.deepEqual(JSON.parse(Buffer.from(new URL(urls[1]).searchParams.get('filter'), 'base64').toString()),
    { pages: 2, category: '', year: '', month: '', keyword: '', direction: 'latest' })
  assert.deepEqual(lists.map((l) => [l.fetched, l.entries.length]), [[12, 12], [1, 1], [0, 0]])
  const akmu = entries.find((e) => e.detailId === 'AKMU2027')
  assert.deepEqual({ ...akmu }, {
    detailId: 'AKMU2027', sourceUrl: 'https://www.tmc.taipei/tw/blog/show/AKMU2027', pageUrl: urls[0],
    title: 'AKMU ASIA TOUR 2027［AKDONGDEUL］IN TAIPEI', category: '演唱會', dateStart: '2027-01-16', dateEnd: '2027-01-16', hall: '表演廳',
  })
  const k21 = entries.find((e) => e.detailId === 'K21')
  assert.deepEqual([k21.dateStart, k21.dateEnd], ['2026-12-12', '2026-12-13'])
  for (const e of entries) assert.match(e.sourceUrl, /^https:\/\/www\.tmc\.taipei\/tw\/blog\/show\/[^/?#]+$/)
})

test('Zepp New Taipei：一個月一頁、往後 4 個月；開演時間、表演者；(取消) 不收', () => {
  const { urls, lists, entries } = listAll('zepp-new-taipei')
  assert.deepEqual(urls, ['2026&_m=11', '2026&_m=12', '2027&_m=1', '2027&_m=2'].map((q) => `https://www.zepp.co.jp/hall/newtaipei/schedule/?_y=${q}`))
  // 年底跨年
  assert.deepEqual(v.VENUE_CALENDAR_PARSERS.zepp.listPageUrls(C['zepp-new-taipei'], '2026-12-31').map((u) => new URL(u).search),
    ['?_y=2026&_m=12', '?_y=2027&_m=1', '?_y=2027&_m=2', '?_y=2027&_m=3'])
  assert.deepEqual(lists.map((l) => l.entries.length), [13, 7, 6, 0])
  const teenTop = entries.find((e) => e.performer === 'TEEN TOP')
  assert.deepEqual([teenTop.dateStart, teenTop.showTime, teenTop.category], ['2026-11-29', '18:00', 'live'])
  assert.match(teenTop.sourceUrl, /^https:\/\/www\.zepp\.co\.jp\/hall\/newtaipei\/schedule\/single\/\?rid=164868$/)
  const cancelled = entries.find((e) => /AKASAKI/.test(e.performer))
  assert.equal(cancelled.category, 'cancelled')
  const sel = v.selectVenueEntries([...entries, { ...cancelled, detailId: 'x', performer: 'TWICE', title: '(取消)TWICE', dateStart: '2026-12-31', dateEnd: '2026-12-31' }], IDOLS, TODAY, C['zepp-new-taipei'].categories)
  assert.deepEqual(sel.eligible.map(({ entry, idol }) => [idol.id, entry.dateStart]), [['artms', '2027-01-03'], ['kard', '2027-01-10']])
  assert.equal(sel.skipped_category, 1, '取消場次不收')
})

test('高流：只讀初始 HTML 的 var items（JSON.parse、不執行程式）；只收「表演」＋名單內藝人', () => {
  const { lists, entries } = listAll('kpmc')
  assert.deepEqual([lists[0].fetched, entries.length], [45, 45])
  const sel = v.selectVenueEntries(entries, IDOLS, TODAY, C.kpmc.categories)
  assert.deepEqual(sel.eligible.map(({ entry, idol }) => [idol.id, entry.dateStart, entry.showTime, entry.hall]),
    [['doh-kyung-soo', '2026-12-19', '18:00', '海音館'], ['doh-kyung-soo', '2026-12-20', '17:00', '海音館']])
  for (const e of entries) assert.match(e.sourceUrl, /^https:\/\/kpmc\.com\.tw\/program\/[^/#]+\/#show-\d+$/)
  const [d1, d2] = sel.eligible.map(({ entry }) => entry)
  assert.deepEqual([d1.sourceUrl, d2.sourceUrl], ['https://kpmc.com.tw/program/2026-hih-1219/#show-16357', 'https://kpmc.com.tw/program/2026-hih-1220/#show-16371'])
  // 防呆：萬一同一檔多場共用一個節目頁，連結加場次片段 → 每場各自的 source_hash（資料庫唯一，不會互相覆蓋）
  const shared = tw.parseKpmcList('<script>var items={"a":[' + [1, 2].map((id) => `{"id":${id},"link":"https://kpmc.com.tw/program/x/","date_time":"12.2${id} (Sun) 19:00","year":"2026","desc":"EXO LIVE","show_category":134}`).join(',') + ']};</script>', C.kpmc.listUrl, C.kpmc).entries
  const p = v.VENUE_CALENDAR_PARSERS.kpmc
  assert.deepEqual(shared.map((e) => e.sourceUrl), ['https://kpmc.com.tw/program/x/#show-1', 'https://kpmc.com.tw/program/x/#show-2'])
  assert.notEqual(p.fromListEntry(shared[0], 'i', SOURCE(C.kpmc), C.kpmc).source_hash, p.fromListEntry(shared[1], 'i', SOURCE(C.kpmc), C.kpmc).source_hash)
  // 沒填時間（00:00）→ 不當成開演時間
  const noTime = entries.filter((e) => e.detailId === '14124' || e.detailId === '15243')
  assert.deepEqual(noTime.map((e) => e.showTime), [undefined, undefined])
  // 表演者欄是主辦／場館名稱 → 不會誤配到名單藝人
  assert.equal(v.selectVenueEntries(entries.filter((e) => e.performer === '高雄流行音樂中心'), IDOLS, '2026-01-01', []).eligible.length, 0)
  // 惡意 items：程式碼不會被執行；資料不完整或找不到 → 丟錯（這次執行記成失敗，不會默默變 0 筆）
  globalThis.__pwned = false
  const evil = '<script>var items=[{"a":1}];globalThis.__pwned=true;</script>'
  assert.doesNotThrow(() => tw.parseKpmcList(evil, C.kpmc.listUrl, C.kpmc))
  assert.equal(globalThis.__pwned, false)
  assert.throws(() => tw.parseKpmcList('<script>var items=[{"a":</script>', C.kpmc.listUrl, C.kpmc), /不完整/)
  assert.throws(() => tw.parseKpmcList('<html>改版了</html>', C.kpmc.listUrl, C.kpmc), /找不到/)
})

test('臺北小巨蛋：伺服器端 HTML 列表；多日場一筆（起訖＋日期說明）', () => {
  const { lists, entries } = listAll('taipei-arena')
  assert.equal(lists[0].entries.length, 6)
  const hebe = entries.find((e) => /田馥甄/.test(e.title))
  assert.deepEqual([hebe.title, hebe.dateStart, hebe.dateEnd, hebe.dateLabel], ['田馥甄 要去什麼地方 2026台北小巨蛋演唱會', '2026-12-12', '2026-12-20', '12/12、12/13、12/15、12/18、12/19、12/20'])
  assert.match(hebe.sourceUrl, /^https:\/\/www\.arena\.taipei\/News_Content\.aspx\?/)
  assert.deepEqual(tw.parseArenaTitle('2026/12/26、12/27《Mr. Children Tour 2026》'), { dates: ['2026-12-26', '2026-12-27'], range: false, title: 'Mr. Children Tour 2026' })
  // 跨年：12/31、1/1
  assert.deepEqual(tw.parseArenaTitle('2026/12/31、1/1《跨年》').dates, ['2026-12-31', '2027-01-01'])
  // 日期亂序、不存在的日期 → 不猜，略過
  assert.equal(tw.parseArenaTitle('2026/12/20、12/13《X》'), null)
  assert.equal(tw.parseArenaTitle('2026/02/30《X》'), null)
  assert.equal(tw.parseArenaTitle('最新消息：場地維護公告'), null)
  // 區間寫法：起訖兩天、日期說明用 ~
  assert.deepEqual(tw.parseArenaTitle('2026/12/12~12/20《X》'), { dates: ['2026-12-12', '2026-12-20'], range: true, title: 'X' })
  assert.deepEqual(tw.parseArenaTitle('2026/12/30～1/2《X》').dates, ['2026-12-30', '2027-01-02'])
  const ranged = tw.parseTaipeiArenaList('<a href="News_Content.aspx?n=1&s=ABC123" title="2026/12/12~12/20《EXO》">x</a>', C['taipei-arena'].listUrl, C['taipei-arena']).entries[0]
  assert.deepEqual([ranged.dateStart, ranged.dateEnd, ranged.dateLabel], ['2026-12-12', '2026-12-20', '12/12~12/20'])
  // 看不懂的格式不猜
  for (const t of ['2026/12/5-6《X》', '2026/12/20~12/13《X》', '2026/12/12、《X》', '2026/12/12(六)、12/13(日)《X》', '2026/12/12至12/20《X》', '2026/12/12及12/13《X》', '2026/12/12－12/20《X》']) assert.equal(tw.parseArenaTitle(t), null, t)
})

test('連結一律同站 https：外站、http、javascript、同網域其他路徑都不收（全部不收時當版型問題丟錯）', () => {
  const tmc = `<a class="c-card-clip-wrap" href="https://evil.example.com/tw/blog/show/x"><div class="c-card-clip__title">EXO</div><div class="c-card-clip__info"><span class="date">2026.12.20</span></div></a>
    <a class="c-card-clip-wrap" href="javascript:alert(1)"><div class="c-card-clip__title">EXO</div><div class="c-card-clip__info"><span class="date">2026.12.20</span></div></a>`
  assert.throws(() => tw.parseTmcList(tmc, C.tmc.listUrl, C.tmc), /解析不出來/)
  const zepp = `<div class="swiper-scheduleWrap"></div><div class="sch-contentWrap"><a class="sch-content" href="http://www.zepp.co.jp/hall/newtaipei/schedule/single/?rid=1"></a><a class="sch-content" href="https://zepp.evil.jp/hall/newtaipei/schedule/single/?rid=2"></a></div>`
  assert.throws(() => tw.parseZeppList(zepp, C['zepp-new-taipei'].listUrl, C['zepp-new-taipei']), /解析不出來/)
  const arena = `<a href="https://evil.example.com/News_Content.aspx?s=1" title="2026/12/20《EXO》">x</a><a href="https://www.arena.taipei/Other.aspx?x=News_Content.aspx&s=2" title="2026/12/20《EXO》">x</a>`
  assert.throws(() => tw.parseTaipeiArenaList(arena, C['taipei-arena'].listUrl, C['taipei-arena']), /解析不出來/)
  // 同網域但不是本館節目頁的路徑也不收（例：Zepp 其他館、高流新聞頁）
  const zeppOther = `<div class="swiper-scheduleWrap"></div><div class="sch-contentWrap"><a class="sch-content" href="https://www.zepp.co.jp/hall/sapporo/schedule/single/?rid=3"><span class="sch-content-date__year">2026</span><span class="sch-content-date__month">12.20</span><span class="sch-content-text__ttl">EXO</span></a></div>`
  assert.throws(() => tw.parseZeppList(zeppOther, C['zepp-new-taipei'].listUrl, C['zepp-new-taipei']), /解析不出來/)
  const kpmcOther = '<script>var items={"a":[{"id":1,"link":"https://kpmc.com.tw/news/x/","date_time":"12.20 (Sun) 19:00","year":"2026","desc":"EXO","show_category":134}]};</script>'
  assert.throws(() => tw.parseKpmcList(kpmcOther, C.kpmc.listUrl, C.kpmc), /解析不出來/)
  assert.equal(tw.parseKpmcList(kpmcOther.replace('/news/x/', '/program/x/'), C.kpmc.listUrl, C.kpmc).entries.length, 1)
})

test('取消／延期：四館都改成 cancelled、分類篩選不收', () => {
  const tmc = `<a class="c-card-clip-wrap" href="/tw/blog/show/EXO1"><span class="c-tag">演唱會</span><div class="c-card-clip__title">【取消】EXO LIVE</div><div class="c-card-clip__info"><span class="date">2026.12.20</span></div></a>`
  const [t] = tw.parseTmcList(tmc, 'https://www.tmc.taipei/tw/blog/show?filter=x', C.tmc).entries
  assert.equal(t.category, 'cancelled')
  const [a] = tw.parseTaipeiArenaList('<a href="News_Content.aspx?n=1&s=AB12" title="2026/12/20《(延期)EXO LIVE》">x</a>', C['taipei-arena'].listUrl, C['taipei-arena']).entries
  assert.equal(a.category, 'cancelled')
  const [k] = tw.parseKpmcList('<script>var items={"a":[{"id":9,"link":"https://kpmc.com.tw/program/x/","date_time":"12.20 (Sun) 19:00","year":"2026","desc":"EXO LIVE","show_category":134,"state":"cancel"}]};</script>', C.kpmc.listUrl, C.kpmc).entries
  assert.equal(k.category, 'cancelled')
  for (const [e, c] of [[t, C.tmc], [a, C['taipei-arena']], [k, C.kpmc]]) {
    const sel = v.selectVenueEntries([e], IDOLS, TODAY, c.categories)
    assert.deepEqual([sel.eligible.length, sel.skipped_category], [0, 1], c.venueKey)
  }
  // 「取消」只是標題裡的一般字詞（不在括號、不在開頭）→ 不誤判
  const [ok] = tw.parseTaipeiArenaList('<a href="News_Content.aspx?n=1&s=AB13" title="2026/12/20《EXO 不取消的約定》">x</a>', C['taipei-arena'].listUrl, C['taipei-arena']).entries
  assert.equal(ok.category, '已公開活動')
})

test('版型改掉時丟錯（不會默默變 0 筆）；合法的空頁不丟錯', () => {
  assert.throws(() => tw.parseTmcList('<html></html>', C.tmc.listUrl, C.tmc), /版型/)
  assert.equal(tw.parseTmcList(fx('tmc-show-p3'), 'https://www.tmc.taipei/tw/blog/show?filter=x', C.tmc).entries.length, 0)
  assert.throws(() => tw.parseZeppList('<html></html>', C['zepp-new-taipei'].listUrl, C['zepp-new-taipei']), /版型/)
  assert.equal(tw.parseZeppList(fx('zepp-newtaipei-empty'), C['zepp-new-taipei'].listUrl, C['zepp-new-taipei']).entries.length, 0)
  assert.equal(tw.parseZeppList(fx('zepp-newtaipei-2027-06-empty'), C['zepp-new-taipei'].listUrl, C['zepp-new-taipei']).entries.length, 0)
  // 有卡片／資料卻一筆都解析不出來（例：卡片內 class 改名）→ 也當版型改了
  assert.throws(() => tw.parseZeppList(fx('zepp-newtaipei-2026-12').replaceAll('sch-content-date__year', 'x-year'), C['zepp-new-taipei'].listUrl, C['zepp-new-taipei']), /解析不出來/)
  assert.throws(() => tw.parseTmcList(fx('tmc-show-p1').replaceAll('c-card-clip__title', 'x-title'), C.tmc.listUrl, C.tmc), /解析不出來/)
  assert.throws(() => tw.parseKpmcList(fx('kpmc-program').replaceAll('"date_time"', '"x_time"'), C.kpmc.listUrl, C.kpmc), /解析不出來/)
  assert.throws(() => tw.parseTaipeiArenaList(fx('taipei-arena-public-events').replaceAll('News_Content.aspx', 'News_Content.aspx/x'), C['taipei-arena'].listUrl, C['taipei-arena']), /解析不出來/)
  assert.throws(() => tw.parseTaipeiArenaList('<html></html>', C['taipei-arena'].listUrl, C['taipei-arena']), /版型/)
  // 北流網址裡壞掉的 % 編碼 → 略過那張卡，不讓整次失敗
  const bad = `<a class="c-card-clip-wrap" href="/tw/blog/show/%E0%A4%A"><div class="c-card-clip__title">EXO</div><div class="c-card-clip__info"><span class="date">2026.12.20</span></div></a>`
  const good = bad.replace('%E0%A4%A', 'EXO2026')
  assert.deepEqual(tw.parseTmcList(bad + good, 'https://www.tmc.taipei/tw/blog/show?filter=x', C.tmc).entries.map((e) => e.detailId), ['EXO2026'])
})

// ── 3. 候選內容 ──────────────────────────────────────────────────────────────
test('候選：只放標題、日期／時間、場館、連結；country_code TW；沒有圖片或內文', () => {
  for (const key of Object.keys(FIXTURES)) {
    const { c, p, entries } = listAll(key)
    for (const e of entries) {
      const cand = p.fromListEntry(e, 'idol-x', SOURCE(c), c)
      assert.equal(cand.raw_data.country_code, 'TW')
      assert.equal(cand.source_type, 'official_website')
      assert.equal(cand.source_url, e.sourceUrl)
      assert.equal(cand.detected_city, c.cityZh)
      assert.equal(cand.raw_title, e.title)
      const text = JSON.stringify(cand)
      assert.doesNotMatch(text, /<img|\.jpe?g|\.png|\.webp|<p>|<div/i, `${key} ${e.detailId}`)
      assert.deepEqual(cand.raw_content.split('\n').map((l) => l.split(':')[0]).filter((k) => !['Dates', 'Date label', 'Time', 'Category', 'Venue', 'City', 'Address', 'Title', 'Link'].includes(k)), [])
      if (e.showTime) assert.equal(cand.raw_data.starts_at, `${e.dateStart}T${e.showTime}:00+08:00`)
    }
  }
  const { c, p, entries } = listAll('taipei-arena')
  const hebe = p.fromListEntry(entries.find((e) => /田馥甄/.test(e.title)), 'i', SOURCE(c), c)
  assert.deepEqual([hebe.detected_date, hebe.detected_start_date, hebe.detected_end_date, hebe.detected_date_label], ['2026-12-12', '2026-12-12', '2026-12-20', '12/12、12/13、12/15、12/18、12/19、12/20'])
  // 同一筆重算 hash 一致（每天重跑不會被當成內容變動）
  assert.deepEqual(p.fromListEntry(entries[0], 'i', SOURCE(c), c), p.fromListEntry(entries[0], 'i', SOURCE(c), c))
})

// ── 4. 執行器 ────────────────────────────────────────────────────────────────
function fakeSupabase(row, { events = [] } = {}) {
  const writes = []
  return {
    writes,
    from(table) {
      const result = () => {
        if (table === 'crawler_sources') return { data: row, error: null }
        if (table === 'idols') return { data: IDOLS, error: null }
        if (table === 'events') return { data: events, error: null }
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

test('執行器（dry-run）：只抓列表頁、不抓詳情頁；只收名單內藝人；User-Agent 照舊', { timeout: 20_000 }, async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-11-30T03:00:00Z') })
  for (const key of Object.keys(FIXTURES)) {
    const c = C[key]
    const urls = v.VENUE_CALENDAR_PARSERS[c.parserId].listPageUrls(c, TODAY)
    const pages = new Map(urls.map((u, i) => [u, fx(FIXTURES[key][i])]))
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
    assert.equal(r.status, 200, `${key}: ${r.errors.join('\n')}`)
    assert.deepEqual(fetched, urls, `${key} 只抓列表頁`)
    assert.deepEqual(sb.writes, [], `${key} dry-run 不寫資料庫`)
    const want = { tmc: ['AKMU ASIA TOUR 2027［AKDONGDEUL］IN TAIPEI'], 'zepp-new-taipei': ['2027 ARTMS World Tour in TAIPEI', 'KARD 2027 WORLD TOUR ‘NOW HERE’ IN TAIPEI'], kpmc: ['2026－2027 DOH KYUNG SOO CONCERT TOUR ［DAY OFF］ IN KAOHSIUNG', '2026－2027 DOH KYUNG SOO CONCERT TOUR ［DAY OFF］ IN KAOHSIUNG'], 'taipei-arena': [] }[key]
    assert.deepEqual(r.wouldInsertList.map((x) => x.title), want, key)
    fetchMock.mock.restore()
  }
})

test('執行器：同藝人同日已有本館活動 → 不建候選', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-11-30T03:00:00Z') })
  const c = C.kpmc
  t.mock.method(globalThis, 'fetch', async () => new Response(fx('kpmc-program'), { status: 200 }))
  const row = { id: '', source_key: c.sourceKey, name: c.venue.zh, parser_type: 'venue_calendar', source_url: c.listUrl, source_type: 'official_website', config: { venueKey: c.venueKey }, is_active: true, idol_id: null }
  const r = await runVenueCalendarFetcher(fakeSupabase(row, { events: [{ venue_name: '高雄流行音樂中心 海音館', address: null, location_name_zh: null, location: null }] }), { sourceKey: c.sourceKey, dryRun: true })
  assert.equal(r.skipped_existing_event, 2)
  assert.equal(r.wouldInsert, 0)
})

test('執行器（正式寫入）：高流兩場 → 第一場已存在、第二場新增；重跑不會被當成內容變動', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-11-30T03:00:00Z') })
  const c = C.kpmc
  t.mock.method(globalThis, 'fetch', async () => new Response(fx('kpmc-program'), { status: 200 }))
  const row = { id: '', source_key: c.sourceKey, name: c.venue.zh, parser_type: 'venue_calendar', source_url: c.listUrl, source_type: 'official_website', config: { venueKey: c.venueKey }, is_active: true, idol_id: null }
  // 假資料庫：event_candidates 依 source_hash／source_url 查已存的列
  const stored = new Map()
  const writes = []
  const sb = {
    from(table) {
      const filters = {}
      const result = () => {
        if (table === 'crawler_sources') return { data: row, error: null }
        if (table === 'idols') return { data: IDOLS, error: null }
        if (table === 'events') return { data: [], error: null }
        const hit = [...stored.values()].find((x) => x.source_hash === filters.source_hash || x.source_url === filters.source_url)
        return { data: hit ? { id: hit.id, content_hash: hit.content_hash, reviewer_note: null } : null, error: null }
      }
      const q = {
        select: () => q, order: () => q, limit: () => q, eq: (k, val) => { filters[k] = val; return q },
        maybeSingle: async () => result(), then: (res, rej) => Promise.resolve(result()).then(res, rej),
        insert: (payload) => {
          writes.push(['insert', payload.source_url]); const id = `c${stored.size + 1}`; stored.set(id, { id, ...payload })
          return { select: () => ({ single: async () => ({ data: { id }, error: null }) }) }
        },
        update: (payload) => { writes.push(['update', payload]); return { eq: async () => ({ error: null }) } },
      }
      return q
    },
  }
  const parser = v.VENUE_CALENDAR_PARSERS.kpmc
  const first = v.selectVenueEntries(parser.parseList(fx('kpmc-program'), c.listUrl, c).entries, IDOLS, TODAY, c.categories).eligible[0]
  const firstPayload = parser.fromListEntry(first.entry, first.idol.id, { id: '', source_key: c.sourceKey, name: c.venue.zh, parser_type: 'venue_calendar' }, c)
  stored.set('c0', { id: 'c0', ...firstPayload })
  const r1 = await runVenueCalendarFetcher(sb, { sourceKey: c.sourceKey, dryRun: false })
  assert.equal(r1.status, 200, r1.errors.join('\n'))
  assert.deepEqual([r1.inserted, r1.recheck], [1, 0])
  assert.deepEqual(writes, [['insert', 'https://kpmc.com.tw/program/2026-hih-1220/#show-16371']])
  const r2 = await runVenueCalendarFetcher(sb, { sourceKey: c.sourceKey, dryRun: false })
  assert.deepEqual([r2.inserted, r2.recheck, writes.length], [0, 0, 1], '重跑：兩場都已存在且內容相同')
})

// ── 5. 自動上架 ──────────────────────────────────────────────────────────────
test('自動上架：場館行事曆候選帶 country_code → 國家用它；高雄巨蛋舊候選（沒有這欄）照舊由城市推', async () => {
  assert.equal(venueCalendarCountryCode({ raw_data: { country_code: 'TW' } }, 'venue_calendar'), 'TW')
  assert.equal(venueCalendarCountryCode({ raw_data: { country_code: 'tw' } }, 'venue_calendar'), 'TW')
  assert.equal(venueCalendarCountryCode({ raw_data: { country_code: 'ZZ' } }, 'venue_calendar'), null)
  assert.equal(venueCalendarCountryCode({ raw_data: { country_code: 'TW' } }, 'jyp_notice'), null)
  assert.equal(venueCalendarCountryCode({ raw_data: null }, 'venue_calendar'), null)

  // 高雄巨蛋的候選內容不加 country_code（存檔逐字不變，check-asia-venue-foundation.mjs 另有逐字比對）
  const kao = v.VENUE_CALENDAR_PARSERS.kaoarena
  const kaoList = kao.parseList(read('scripts/fixtures/kaoarena/CalendarList-2026.html'), v.KAOARENA_LIST_URL, C.kaoarena)
  const kaoCand = kao.parseDetail(read('scripts/fixtures/kaoarena/CalendarDetail-281.html'), kaoList.entries[0], 'i', SOURCE(C.kaoarena), C.kaoarena)
  assert.ok(!('country_code' in kaoCand.raw_data))
  assert.equal(venueCalendarCountryCode(kaoCand, 'venue_calendar'), null)

  const c = C['zepp-new-taipei']
  const { p, entries } = listAll('zepp-new-taipei')
  const kard = entries.find((e) => e.performer === 'KARD')
  const cs = { id: 'cs-zepp', source_key: c.sourceKey, name: 'Zepp New Taipei 官方行事曆', parser_type: 'venue_calendar', source_type: 'official_website', source_url: c.listUrl }
  const payload = p.fromListEntry(kard, 'kard', cs, c)
  const candidate = { id: 'c1', review_status: 'pending', ai_confidence: null, approved_event_id: null, created_at: '2026-11-30T01:00:00Z', location_name_zh: null, detected_event_sub_type: null, ...payload }
  assert.deepEqual(venueCalendarFields(candidate, 'venue_calendar').time, '16:00')
  const NOW = new Date('2026-11-30T01:00:00Z')
  const calls = []
  const impl = {
    readAutoPublishEnabled: async () => ({ enabled: true }),
    loadContext: async () => ({ candidates: [candidate], ctx: { now: NOW, idols: [{ id: 'kard', name: 'KARD', is_active: true }], crawlerSources: [cs], events: [], eventSources: [] }, idolNames: new Map([['kard', 'KARD']]) }),
    getEvent: async () => null, insertDraftEvent: async () => ({ id: 'new-1' }), linkCandidate: async () => ({ updated: 1 }), hasEventSourceUrl: async () => false,
    insertEventSource: async () => ({ ok: true }), insertTicketSale: async () => ({ ok: true }), publishEvent: async () => ({ updated: 1 }),
    fillEventLocation: async () => ({ updated: 1 }), markCandidateApproved: async () => ({ updated: 1 }), parkCandidate: async () => ({ updated: 1 }),
  }
  const store = Object.fromEntries(Object.entries(impl).map(([name, fn]) => [name, async (...args) => { calls.push({ name, args: structuredClone(args) }); return fn(...args) }]))
  await runAutoPublish(store, { touched: [touchedFromPayload('c1', 'cs-zepp', 'inserted', {})], now: NOW })
  const [[row]] = calls.filter((x) => x.name === 'insertDraftEvent').map((x) => x.args)
  assert.deepEqual([row.country_code, row.country, row.country_flag, row.city, row.venue_name, row.time, row.time_status],
    ['TW', '台灣', '🇹🇼', '新北', 'Zepp New Taipei', '16:00', 'announced'])
  assert.equal(row.trust_level, 'official')
  assert.ok(calls.some((x) => x.name === 'publishEvent'), '官方來源、名單內藝人、無重複 → 自動上架')
})

test('同一場比對：本館各種寫法都視為同場館', () => {
  const base = { idolId: 'i', date: '2026-12-19' }
  assert.ok(isSameShow({ ...base, venue: '高雄流行音樂中心' }, { ...base, venue: 'Kaohsiung Music Center' }))
  assert.ok(isSameShow({ ...base, venue: '臺北小巨蛋' }, { ...base, venue: 'Taipei Arena' }))
  assert.ok(isSameShow({ ...base, venue: '臺北流行音樂中心' }, { ...base, venue: 'Taipei Music Center' }))
})

test('沒有新的 migration；新檔案不讀環境變數、不碰資料庫、不呼叫站內 API', () => {
  const migrations = readdirSync(new URL('../supabase/migrations/', import.meta.url))
  assert.ok(!migrations.some((f) => /asia|tmc|zepp|kpmc|taipei_arena|venues_tw/i.test(f)))
  const s = read('src/lib/crawlers/venueCalendarTw.ts')
  assert.doesNotMatch(s, /\bfetch\(|process\.env|supabase|admin-ajax|wp-json|\/api\/|eval\(|new Function/i)
})
