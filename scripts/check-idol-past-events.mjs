// 執行方式：node scripts/check-idol-past-events.mjs
// 不連網、不連庫（用假的 fetch 攔截 Supabase 請求）。核對藝人頁「過去的活動」（藝人主頁豐富化 PR 1）：
// 1. getIdolPastEvents 只查這位藝人、已發布、公開可信度、非取消、一年內已結束，新到舊、最多 50 場。
// 2. 查詢失敗回空陣列，不讓整頁失敗；回來的列再用 isEventEnded 過濾一次。
// 3. 排序、分組、日期文字（不用「昨天」這類相對說法）。
// 4. 頁面接上區塊、仍是 ISR 300；分享圖不多查。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { registerHooks } from 'node:module'
import { fileURLToPath } from 'node:url'

registerHooks({
  resolve(specifier, context, nextResolve) {
    const inProject = !String(context.parentURL ?? '').includes('/node_modules/')
    return nextResolve(
      inProject && specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier) ? `${specifier}.ts` : specifier,
      context,
    )
  },
})

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const read = (path) => readFileSync(join(ROOT, path), 'utf8')

let pending = Promise.resolve()
let failed = 0
function check(name, fn) {
  pending = pending.then(async () => {
    try {
      await fn()
      console.log(`PASS ${name}`)
    } catch (err) {
      failed++
      console.log(`FAIL ${name}\n  ${err?.message ?? err}`)
    }
  })
}

process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://supabase.invalid'
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon-key-for-check-only'
const requests = []
let eventsStatus = 200
let eventsRows = []
globalThis.fetch = async (input) => {
  const url = new URL(typeof input === 'string' ? input : input.url ?? input.toString())
  requests.push(url)
  const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  if (url.pathname.endsWith('/rest/v1/events')) {
    return eventsStatus === 200 ? json(200, eventsRows) : json(eventsStatus, { code: 'XX000', message: 'boom', details: null, hint: null })
  }
  return json(200, [])
}
const originalConsoleError = console.error
const eventsRequest = () => requests.filter((u) => u.pathname.endsWith('/rest/v1/events')).at(-1)

const events = await import('../src/lib/supabase/events.ts')
const past = await import('../src/lib/idolPastEvents.ts')

// 台北 2026-11-30 23:00
const NOW = new Date('2026-11-30T15:00:00.000Z')

const row = (over) => ({
  id: 'e', idol_id: 'uuid-1', idol_name: 'TWICE', title: 'T', type: 'concert', sub_type: null, status: 'confirmed',
  trust_level: 'official', date: '2026-11-01', start_date: '2026-11-01', end_date: null, date_label: null,
  time: null, location: null, location_name_zh: null, city: '台北', venue_name: '臺北小巨蛋', address: null, map_url: null,
  display_title_zh: null, display_summary_zh: null, translation_status: null, country: '台灣', country_flag: 'TW',
  country_code: 'TW', time_status: null, description: null, tags: [], ticket_url: null, stream_url: null,
  published_at: null, updated_at: null,
  idols: { slug: 'twice', avatar_url: null, color: null }, event_sources: [],
  ...over,
})

check('日期條件：結束日（end_date ?? start_date ?? date）在 [一年前, 今天) 之間', () => {
  assert.equal(
    events.buildPastEventsDateFilter('2025-11-30', '2026-11-30'),
    'and(end_date.not.is.null,end_date.gte.2025-11-30,end_date.lt.2026-11-30),'
      + 'and(end_date.is.null,start_date.not.is.null,start_date.gte.2025-11-30,start_date.lt.2026-11-30),'
      + 'and(end_date.is.null,start_date.is.null,date.gte.2025-11-30,date.lt.2026-11-30)',
  )
  assert.throws(() => events.buildPastEventsDateFilter('2025-11-30', '2026-11-30)&x=1'), /Invalid date key/)
  assert.throws(() => events.buildPastEventsDateFilter('', '2026-11-30'), /Invalid date key/)
})

check('預設值：Dave 核准 1 年、最多 50 場；資料庫先多取 200 筆再依結束日截斷', () => {
  assert.equal(events.IDOL_PAST_EVENTS_LOOKBACK_DAYS, 365)
  assert.equal(events.IDOL_PAST_EVENTS_LIMIT, 50)
  assert.equal(events.IDOL_PAST_EVENTS_FETCH_LIMIT, 200)
})

check('查詢：只查這位藝人、公開條件、新到舊、先取 200 筆、明列欄位與 FK 指名', async () => {
  requests.length = 0
  eventsRows = []
  await events.getIdolPastEvents('twice', { now: NOW })
  const url = eventsRequest()
  assert.ok(url, '沒有送出查詢')
  const select = url.searchParams.get('select')
  assert.doesNotMatch(select, /(^|,)\*(,|$)/, '不可用 select(*)')
  assert.match(select, /idols!events_idol_id_fkey!inner\(slug,avatar_url,color\)/)
  assert.match(select, /event_sources\(id,event_id,level,label,type,url\)/)
  for (const column of events.PUBLISHED_EVENT_COLUMNS) assert.ok(select.split(',').includes(column), `select 少了 ${column}`)
  assert.equal(url.searchParams.get('idols.slug'), 'eq.twice')
  assert.equal(url.searchParams.get('is_published'), 'eq.true')
  assert.equal(url.searchParams.get('status'), 'neq.cancelled')
  assert.equal(url.searchParams.get('trust_level'), 'in.(official,media,aggregator)')
  assert.equal(url.searchParams.get('or'), `(${events.buildPastEventsDateFilter('2025-11-30', '2026-11-30')})`)
  assert.equal(url.searchParams.get('order'), 'date.desc')
  assert.equal(url.searchParams.get('limit'), '200')
})

check('回來的列再過濾：今天結束、還在進行、別的藝人都不算過去', async () => {
  eventsRows = [
    row({ id: 'ended', date: '2026-11-20', start_date: '2026-11-20' }),
    row({ id: 'today', date: '2026-11-30', start_date: '2026-11-30' }),
    row({ id: 'ongoing', date: '2026-11-28', start_date: '2026-11-28', end_date: '2026-12-01' }),
    row({ id: 'other', date: '2026-11-10', start_date: '2026-11-10', idols: { slug: 'itzy', avatar_url: null, color: null } }),
  ]
  const result = await events.getIdolPastEvents('twice', { now: NOW })
  eventsRows = []
  assert.deepEqual(result.map((e) => e.id), ['ended'])
  assert.equal(result[0].venueName, '臺北小巨蛋')
})

check('依結束日排序後才截斷：早開始、最近才結束的長期活動不會被截掉', async () => {
  eventsRows = [
    row({ id: 'single-11-25', date: '2026-11-25', start_date: '2026-11-25' }),
    row({ id: 'single-11-20', date: '2026-11-20', start_date: '2026-11-20' }),
    row({ id: 'long-run', date: '2026-08-01', start_date: '2026-08-01', end_date: '2026-11-28' }),
  ]
  const result = await events.getIdolPastEvents('twice', { now: NOW, limit: 2 })
  eventsRows = []
  assert.deepEqual(result.map((e) => e.id), ['long-run', 'single-11-25'])
})

check('查詢失敗：預設回空陣列；藝人頁用 throwOnQueryError 丟錯（ISR 保留舊頁）', async () => {
  eventsStatus = 500
  console.error = () => {}
  try {
    assert.deepEqual(await events.getIdolPastEvents('twice', { now: NOW }), [])
    await assert.rejects(events.getIdolPastEvents('twice', { now: NOW, throwOnQueryError: true }), /query failed/)
  } finally {
    eventsStatus = 200
    console.error = originalConsoleError
  }
  requests.length = 0
  assert.deepEqual(await events.getIdolPastEvents('', { now: NOW }), [])
  assert.equal(eventsRequest(), undefined, '空 slug 不該送查詢')
  await assert.rejects(events.getIdolPastEvents('twice', { limit: 0 }), RangeError)
  await assert.rejects(events.getIdolPastEvents('twice', { lookbackDays: 0 }), RangeError)
})

check('排序：結束日新到舊，同日再依開始日、id', () => {
  const sorted = past.sortPastEvents([
    { id: 'b', date: '2026-10-01' },
    { id: 'a', date: '2026-11-01' },
    { id: 'multi', date: '2026-09-01', endDate: '2026-11-01' },
    { id: 'c', date: '2026-10-01' },
  ])
  assert.deepEqual(sorted.map((e) => e.id), ['a', 'multi', 'b', 'c'])
})

check('日期文字：單日、跨日、跨年；不用相對說法', () => {
  assert.equal(past.formatPastEventDate({ id: '1', date: '2026-11-28' }), '11/28（六）')
  assert.equal(past.formatPastEventDate({ id: '1', date: '2026-11-28', endDate: '2026-11-29' }), '11/28（六） – 11/29（日）')
  assert.equal(past.formatPastEventDate({ id: '1', date: '2025-12-31', endDate: '2026-01-01' }), '2025/12/31（三） – 2026/1/1（四）')
  assert.equal(past.formatPastEventDate({ id: '1', date: '2026-11-29', endDate: '2026-11-29' }), '11/29（日）')
  assert.doesNotMatch(past.formatPastEventDate({ id: '1', date: '2026-11-29' }), /昨天|今天/)
})

check('分組：依結束年月，保持順序', () => {
  const groups = past.groupPastEventsByMonth(past.sortPastEvents([
    { id: 'a', date: '2026-11-20' },
    { id: 'b', date: '2026-11-02' },
    { id: 'c', date: '2026-10-31', endDate: '2026-11-01' },
    { id: 'd', date: '2025-12-24' },
  ]))
  assert.deepEqual(groups.map((g) => [g.label, g.events.map((e) => e.id)]), [
    ['2026 年 11 月', ['a', 'b', 'c']],
    ['2025 年 12 月', ['d']],
  ])
  assert.equal(past.PAST_EVENTS_INITIAL_VISIBLE, 6)
})

const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n')

check('頁面：接上「過去的活動」、仍是 ISR 300、不讀 cookies', () => {
  const page = stripComments(read('src/app/idols/[slug]/page.tsx'))
  assert.match(page, /export const revalidate = 300\b/)
  assert.doesNotMatch(page, /force-dynamic|cookies\(|next\/headers/)
  assert.match(page, /getIdolPastEventsForPage\(slug\)/)
  assert.match(page, /<PastEventsSection events=\{pastEvents\}/)
  const section = stripComments(read('src/app/idols/[slug]/PastEventsSection.tsx'))
  assert.doesNotMatch(section, /'use client'/, '區塊應是伺服器元件')
  assert.match(section, /if \(events\.length === 0\) return null/)
  assert.match(section, /<details/)
  assert.match(section, /href=\{`\/events\/\$\{event\.id\}`\}/)
  assert.match(section, /過去的活動/)
  assert.match(section, /IDOL_PAST_EVENTS_LIMIT/, '文案上限要用常數')
  const data = read('src/app/idols/[slug]/data.ts')
  assert.match(data, /getIdolPastEvents\(slug, \{ throwOnQueryError: true \}\)/)
})

check('分享圖不多查：getIdolDetail 沒有呼叫 getIdolPastEvents', () => {
  const data = read('src/app/idols/[slug]/data.ts')
  const detailBody = data.split('export const getIdolDetail')[1].split('export const getIdolPastEventsForPage')[0]
  assert.doesNotMatch(detailBody, /getIdolPastEvents/)
  assert.doesNotMatch(read('src/app/idols/[slug]/opengraph-image.tsx'), /PastEvents/)
})

await pending
if (failed) {
  console.log(`\n${failed} 項失敗`)
  process.exit(1)
}
console.log('\n全部通過')
