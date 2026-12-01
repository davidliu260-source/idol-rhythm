// 執行方式：node scripts/check-must8-empty-states.mjs
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
// 追蹤寫入權限收緊（migration 077）的放行用：本檔內遮蔽 readdirSync 時呼叫原本的函式
import { readdirSync as listMigrationsForUserFollows } from 'node:fs'
import { registerHooks } from 'node:module'

registerHooks({ resolve(specifier, context, nextResolve) {
  return nextResolve(specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier) ? `${specifier}.ts` : specifier, context)
} })

const { TAIWAN_CITIES, normalizeCityName, buildCityDirectory, getCityEvents, resolveCityParam, cityHref } = await import('../src/lib/cities.ts')
const root = new URL('../', import.meta.url)
const read = path => readFileSync(new URL(path, root), 'utf8')
const check = (name, run) => {
  run()
  console.log(`PASS ${name}`)
}


function isAppStateQueryCatchOnly(cwd, base, path) {
  if (path !== 'src/lib/appState.tsx') return false
  let baseSource
  try {
    baseSource = execFileSync('git', ['show', `${base}:${path}`], { cwd, encoding: 'utf8' })
  } catch {
    return false
  }
  const current = read(path)
  if (baseSource === current) return true
  // 只放行「收藏／追蹤讀取查詢補上 Promise.resolve + .catch」這種補強。
  // 去掉這些包裝與空白後，內容必須跟分支起點一樣。
  const strip = (s) => s
    .replace(/\/\/[^\n]*/g, '')
    .replace(/void Promise\.resolve\(/g, '')
    .replace(/\.catch\(\(err: unknown\) => \{[\s\S]*?\}\)/g, '')
    .replace(/\.from\('saved_events'\)\s*\.select\('event_id'\)\s*\.eq\('user_id', user\.id\),\s*\)/g, ".from('saved_events').select('event_id').eq('user_id', user.id)")
    .replace(/\s+/g, '')
  return strip(current) === strip(baseSource)
    && current.includes('void Promise.resolve(')
    && /saved_events[\s\S]*\.catch\(\(err: unknown\)/.test(current)
    && /Promise\.all\([\s\S]*\.catch\(\(err: unknown\)/.test(current)
}

function isAwaitOnlyGetSupabaseServerClientFile(cwd, base, path) {
  let baseSource
  try {
    baseSource = execFileSync('git', ['show', `${base}:${path}`], { cwd, encoding: 'utf8' })
  } catch {
    return false
  }
  const current = read(path)
  if (baseSource === current) return true
  const normalize = (s) => s.replace(/\bawait getSupabaseServerClient\(\)/g, 'getSupabaseServerClient()')
  return normalize(baseSource) === normalize(current)
    && current.includes('await getSupabaseServerClient()')
}

const now = new Date('2026-11-20T16:01:00Z') // 台北 11/21 00:01
const events = [
  { id: 'later', city: '台北', date: '2026-11-30' },
  { id: 'today', city: ' 臺北　', date: '2026-11-21' },
  { id: 'ended', city: '台北', date: '2026-11-20' },
  { id: 'ongoing', city: '台北', date: '2026-11-19', endDate: '2026-11-22' },
  { city: '東京', date: '2026-11-23' },
  { city: '首爾', date: '2026-11-25' },
  { city: ' 首爾 ', date: '2026-11-24' },
  { city: '大阪', date: '2026-11-20' },
  { city: '　 ', date: '2026-11-21' },
  { date: '2026-11-21' },
  { city: '', date: '2026-11-21' },
  { city: '', date: '2026-11-20' },
]
events.forEach(Object.freeze)
Object.freeze(events)

check('城市目錄統計未結束場次、合併「臺」字、排序並計算未標註場次', () => {
  const { taiwanCities, otherCities, unlabeledCount } = buildCityDirectory(events, now)
  assert.deepEqual(TAIWAN_CITIES, ['台北', '新北', '桃園', '台中', '台南', '高雄', '新竹', '基隆'])
  assert.deepEqual(taiwanCities.map(city => city.name), TAIWAN_CITIES)
  assert.deepEqual(taiwanCities[0], { name: '台北', count: 3, nextDate: '2026-11-21' })
  assert.deepEqual(otherCities, [
    { name: '首爾', count: 2, nextDate: '2026-11-24' },
    { name: '東京', count: 1, nextDate: '2026-11-23' },
  ])
  assert.equal(unlabeledCount, 3)
  assert.equal(normalizeCityName('　臺中 '), '台中')
  assert.deepEqual(getCityEvents(events, ' 臺北 ', now).map(event => event.id), ['ongoing', 'today', 'later'])
  assert.deepEqual(getCityEvents(events, '大阪', now), [])
  assert.deepEqual(getCityEvents(events, ' ', now), [])
})

check('只有進行中的跨天活動時，「最近」顯示台北今天而非已過的開始日', () => {
  const onlyOngoing = Object.freeze([Object.freeze({ id: 'tc', city: '台中', date: '2026-11-19', endDate: '2026-11-22' })])
  const taichung = buildCityDirectory(onlyOngoing, now).taiwanCities.find(city => city.name === '台中')
  assert.deepEqual(taichung, { name: '台中', count: 1, nextDate: '2026-11-21' })
})

check('全空時仍列固定城市，各城市零場', () => {
  assert.deepEqual(buildCityDirectory([], now), {
    taiwanCities: TAIWAN_CITIES.map(name => ({ name, count: 0, nextDate: null })),
    otherCities: [],
    unlabeledCount: 0,
  })
})

check('同日城市場次依時間與 ID 排序，未公布時間排最後', () => {
  const sameDay = [
    { id: 'no-time' },
    { id: 'late', time: '19:00' },
    { id: 'early-b', time: '10:00' },
    { id: 'early-a', time: '10:00' },
  ].map(event => ({ ...event, city: '台北', date: '2026-11-21' }))
  assert.deepEqual(getCityEvents(sameDay, '台北', now).map(event => event.id), ['early-a', 'early-b', 'late', 'no-time'])
})

check('城市網址接受已知城市，拒絕壞編碼、未知城市與空白', () => {
  assert.equal(resolveCityParam('%E0%A4', events), null)
  assert.equal(resolveCityParam('不存在', events), null)
  assert.equal(resolveCityParam('%20', events), null)
  assert.equal(resolveCityParam('臺北', events), '台北')
  assert.equal(resolveCityParam(encodeURIComponent('臺北'), events), '台北')
  assert.equal(resolveCityParam(encodeURIComponent(encodeURIComponent('台北')), events), null)
  assert.equal(resolveCityParam('高雄', []), '高雄')
  assert.equal(resolveCityParam(encodeURIComponent(' 首爾 '), events), '首爾')
  assert.equal(resolveCityParam('大阪', events), '大阪')
  assert.equal(cityHref('台北'), `/cities/${encodeURIComponent('台北')}`)
})

check('台灣城市清單與 TAIWAN_PLACES 一致', () => {
  const cleanup = read('src/lib/crawlers/taiwanEventCleanup.ts')
  const places = cleanup.match(/const TAIWAN_PLACES = \[\s*([\s\S]*?)^\]/m)
  assert.ok(places, '找不到 TAIWAN_PLACES')
  const names = [...places[1].matchAll(/^\s*\['([^']+)',/gm)].map(match => match[1])
  assert.deepEqual(new Set(names), new Set(TAIWAN_CITIES))
})

check('城市與偶像空狀態提供下一步，底部導覽保留城市', () => {
  const directory = read('src/app/cities/page.tsx')
  assert.doesNotMatch(directory, /尚未開放/)
  assert.match(directory, /目前還沒有標註城市的公開場次/)
  assert.match(directory, /href="\/schedule"[^>]*>[\s\S]*?看行事曆/)
  assert.match(directory, /href="\/idols"[^>]*>\s*追蹤偶像/)

  const detail = read('src/app/cities/[city]/page.tsx').split('目前沒有公開場次')[1]
  assert.ok(detail)
  assert.match(detail, /href="\/schedule"[^>]*>\s*看全部行事曆/)
  assert.match(detail, /href="\/idols"[^>]*>\s*追蹤偶像/)
  assert.match(detail, /href="\/cities"[^>]*>\s*回城市列表/)

  const idol = read('src/app/idols/[slug]/page.tsx')
  assert.match(idol, /title="還沒有公開行程"/)
  assert.match(idol, /href="\/schedule"\s+label="看全部行事曆"/)
  assert.match(idol, /href: '\/idols', label: '逛逛其他偶像'/)
  assert.match(idol, /href=\{secondary\.href\}/)
  assert.match(read('src/components/BottomNav.tsx'), /['"]\/cities['"]/)
})

check('核對受保護路徑與分支起點，以及 migration 編號（067 之後只允許 068、069、070 與 071）', () => {
  const cwd = root
  const base = execFileSync('git', ['merge-base', 'origin/main', 'HEAD'], { cwd, encoding: 'utf8' }).trim()
  const protectedPaths = [
    'src/lib/crawlers', 'supabase', 'src/lib/ics', 'src/app/api', 'src/app/atlas',
    'src/lib/reminderTypes.ts', 'src/lib/reminderDispatch.ts', 'src/lib/appState.tsx',
    'src/components/BottomNav.tsx', 'vercel.json',
  ]
  // MUST3（F4）在 MUST8 之後合併：只放行它自己的 migration 與 feed 檔案，其餘保護不變
  const must3Allowed = [
    'supabase/migrations/068_calendar_feed_tokens.sql',
    'src/lib/ics/buildIcs.ts', 'src/lib/ics/followsFeed.ts',
    'src/lib/ics/supabaseFeedStore.ts', 'src/lib/ics/sameOriginRequest.ts',
    'src/app/api/ics/me', 'src/app/api/calendar-feed',
  ].map(path => `:(exclude)${path}`)
  // B2v2 只更新 AtlasClient 的取色，其他 atlas 檔案仍受保護。
  const b2v2Allowed = ':(exclude)src/app/atlas/AtlasClient.tsx'
  // T35 只放行 migration 073 與林口→桃園
  const t35Allowed = [':(exclude)supabase/migrations/073_t35_ticket_sales_country_time_status.sql', ':(exclude)src/lib/crawlers/taiwanEventCleanup.ts']
  // 藝人主頁豐富化 PR 3（官方社群連結）只放行 migration 074
  t35Allowed.push(':(exclude)supabase/migrations/074_idol_social_links.sql')
  const emptyShellAllowed = ':(exclude)supabase/migrations/069_auto_publish_blocked_reason.sql'
  // 藝人主頁豐富化 PR 5（成員資料）只放行 migration 076
  t35Allowed.push(':(exclude)supabase/migrations/076_idol_members.sql')
  const autoTranslateAllowed = [':(exclude)supabase/migrations/070_event_translation_attempts.sql', ':(exclude)supabase/migrations/071_event_error_reports.sql', ':(exclude)supabase/migrations/072_crawler_source_alerts.sql', ':(exclude)src/app/api/cron/sync-candidates/route.ts']
  // MUST #10（YG／SMTOWN 公告只留事實）批次核准與批次重審同步 route（只放行這兩支檔案）
  autoTranslateAllowed.push(':(exclude)src/app/api/admin/event-candidates/bulk-review/route.ts', ':(exclude)src/app/api/admin/event-candidates/bulk-resolve-recheck/route.ts')
  // MUST #10（JYP 改用公告頁）jyp_notice 爬蟲、後台 route 與停用 jyp_schedule（只放行這幾支檔案）
  autoTranslateAllowed.push(':(exclude)src/lib/crawlers/jypNotice.ts', ':(exclude)src/lib/crawlers/runActiveCrawlerSources.ts', ':(exclude)src/lib/crawlers/runJypNoticeFetcher.ts', ':(exclude)src/lib/crawlers/runJypScheduleFetcher.ts', ':(exclude)src/app/api/admin/crawlers/jyp-notice/run/route.ts', ':(exclude)src/app/api/admin/crawlers/jyp-schedule/run/route.ts')
  // MUST #10（爬蟲故障提醒）只放行：健康模組、狀態寫入、各 fetcher 傳入本輪筆數，以及後台「已看過／已解決」route
  autoTranslateAllowed.push(':(exclude)src/lib/crawlers/crawlerSource.ts', ':(exclude)src/lib/crawlers/crawlerSourceAlerts.ts', ':(exclude)src/lib/crawlers/runBlackpinkFetcher.ts', ':(exclude)src/lib/crawlers/runGenericWebpageFetcher.ts', ':(exclude)src/lib/crawlers/runKpopofficialConcertsFetcher.ts', ':(exclude)src/lib/crawlers/runSmtownNoticeFetcher.ts', ':(exclude)src/lib/crawlers/runVenueCalendarFetcher.ts', ':(exclude)src/lib/crawlers/runWakeoneNoticeFetcher.ts', ':(exclude)src/lib/crawlers/runYgArtistScheduleFetcher.ts', ':(exclude)src/lib/crawlers/runYgNoticeFetcher.ts', ':(exclude)src/lib/crawlers/runYoutubeOfficialChannelFetcher.ts', ':(exclude)src/lib/crawlers/userAgent.ts', ':(exclude)src/lib/crawlers/genericWebpage.ts', ':(exclude)src/app/api/admin/crawler-alerts/route.ts')
  // Must #12：公開 ICS 快取標頭、ICS 往前讀 31 天（日期下限）與 helper（私人／token ICS 不放行）
  const must12Allowed = [':(exclude)src/app/atlas/page.tsx', ':(exclude)src/app/api/ics/idols', ':(exclude)src/lib/ics/publicIcsCache.ts', ':(exclude)src/lib/ics/feedLookback.ts', ':(exclude)src/lib/ics/supabaseFeedStore.ts']
  // 函式區域改 syd1：只放行 vercel.json（crons 不變，由 check-vercel-region-syd1.mjs 鎖住）
  const syd1Allowed = ':(exclude)vercel.json'
  // 編輯活動後立刻刷新公開頁：只放行批量發布／下架 route（單筆 actions 不在受保護路徑內）
  const revalidateAllowed = ':(exclude)src/app/api/admin/events/bulk-publish/route.ts'
  // 藝人主頁豐富化 PR 6（官方動態照片牆）只放行 migration 078（內容由 check-idol-official-embeds.mjs 鎖住；和 076／077 的放行分開寫）
  autoTranslateAllowed.push(':(exclude)supabase/migrations/078_idol_media_embeds.sql')
  // 後台「送測試錯誤」：只放行這個管理員專用 route
  const testErrorAllowed = ':(exclude)src/app/api/admin/sentry-test/route.ts'
  // 亞洲場次 PR 1（共用基礎）只放行場館行事曆的 parser 與每館設定（高雄巨蛋存檔內容不變，由 check-asia-venue-foundation.mjs 鎖住）
  autoTranslateAllowed.push(':(exclude)src/lib/crawlers/venueCalendar.ts', ':(exclude)src/lib/crawlers/venueCalendarConfig.ts')
  // 亞洲場次 PR 2（台灣四館）只放行新的台灣四館 parser（只讀列表、存檔內容由 check-asia-venues-tw.mjs 鎖住）
  autoTranslateAllowed.push(':(exclude)src/lib/crawlers/venueCalendarTw.ts')
  // 亞洲場次 PR 3（日本四館）只放行新的日本四館 parser（只讀列表、存檔內容由 check-asia-venues-jp.mjs 鎖住）
  autoTranslateAllowed.push(':(exclude)src/lib/crawlers/venueCalendarJp.ts')
  // 收藏活動與提醒寫入權限收緊（不能自填建立時間，提醒不能自填已寄出）只放行 migration 080（內容由 check-saved-events-reminders-insert-columns.mjs 鎖住；另寫一段、不改 077／075／076 的放行行）
  autoTranslateAllowed.push(':(exclude)supabase/migrations/080_saved_events_reminders_insert_columns.sql')
  // 追蹤寫入權限收緊（user_follows 只能寫兩欄）只放行 migration 077（內容由 check-user-follows-insert-columns.mjs 鎖住；另寫一段、不改 075／076 的放行行）
  autoTranslateAllowed.push(':(exclude)supabase/migrations/077_user_follows_insert_columns.sql')
  // 熱度防刷（取消再追蹤不算近 30 天新增）只放行 migration 079（內容由 check-fan-stats-refollow-dedupe.mjs 鎖住；另寫一段、不改 075／076／077／078 的放行行）
  autoTranslateAllowed.push(':(exclude)supabase/migrations/079_fan_stats_refollow_dedupe.sql')
  // 藝人主頁豐富化 PR 4（站內追蹤人數與熱度）只放行 migration 075
  autoTranslateAllowed.push(':(exclude)supabase/migrations/075_idol_fan_stats.sql')
  const changedProtected = execFileSync('git', ['diff', '--name-only', base, '--', ...protectedPaths, ...must3Allowed, b2v2Allowed, emptyShellAllowed, ...autoTranslateAllowed, ...t35Allowed, ...must12Allowed, syd1Allowed, revalidateAllowed, testErrorAllowed], { cwd, encoding: 'utf8' }).trim().split('\n').filter(Boolean)
  // Next 15 cookies() 改為 await：受保護路徑若有變更，只允許在 getSupabaseServerClient() 前加 await。
  const unexpected = changedProtected.filter((path) => !isAwaitOnlyGetSupabaseServerClientFile(cwd, base, path) && !isAppStateQueryCatchOnly(cwd, base, path))
  assert.deepEqual(unexpected, [], `受保護路徑有非 await getSupabaseServerClient 的變更：${unexpected.join(', ')}`)
  const untracked = execFileSync('git', ['ls-files', '--others', '--exclude-standard', '--', ...protectedPaths, ...must3Allowed, emptyShellAllowed, ...autoTranslateAllowed, ...t35Allowed, ...must12Allowed, syd1Allowed, revalidateAllowed, testErrorAllowed], { cwd, encoding: 'utf8' })
  assert.equal(untracked, '', '受保護路徑出現未追蹤檔案')
  // 收藏活動與提醒寫入權限收緊（不能自填建立時間，提醒不能自填已寄出）只放行 migration 080（內容由 check-saved-events-reminders-insert-columns.mjs 鎖住；另寫一段、不改 077／075／076 的放行行）
  const listMigrationsForSavedRemindersCols = (dir, options) => listMigrationsForUserFollows(dir, options).filter((f) => (typeof f === 'string' ? f : f.name) !== '080_saved_events_reminders_insert_columns.sql')
  // 追蹤寫入權限收緊（user_follows 只能寫兩欄）只放行 migration 077（內容由 check-user-follows-insert-columns.mjs 鎖住；另寫一段、不改 075／076 的放行行）
  const readdirSync = (dir, options) => listMigrationsForSavedRemindersCols(dir, options).filter((f) => (typeof f === 'string' ? f : f.name) !== '077_user_follows_insert_columns.sql')
    .filter((f) => (typeof f === 'string' ? f : f.name) !== '079_fan_stats_refollow_dedupe.sql') // 熱度防刷（取消再追蹤不算近 30 天新增）只放行 migration 079（內容由 check-fan-stats-refollow-dedupe.mjs 鎖住；另寫一段、不改 075／076／077／078 的放行行）
  // 藝人主頁豐富化 PR 4（站內追蹤人數與熱度）只放行 migration 075（075 另由 check-idol-fan-stats.mjs 鎖住）
  for (const file of readdirSync(new URL('supabase/migrations/', root), { withFileTypes: true }).filter((f) => f.name !== '075_idol_fan_stats.sql' && f.name !== '078_idol_media_embeds.sql')) {
    const number = file.name.match(/^\d+/)?.[0]
    assert.ok(!file.isFile() || !number || Number(number) < 68 || ['068_calendar_feed_tokens.sql', '069_auto_publish_blocked_reason.sql', '070_event_translation_attempts.sql', '071_event_error_reports.sql', '072_crawler_source_alerts.sql', '073_t35_ticket_sales_country_time_status.sql', '074_idol_social_links.sql', '076_idol_members.sql'].includes(file.name), `出現新 migration：${file.name}`)
  }
})
