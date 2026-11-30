// 執行方式：node scripts/check-idol-related-cover.mjs
// 不連網、不連庫。核對藝人主頁豐富化 PR 2：
// 1. pickRelatedIdols：同公司 → 同集團 → 同場館（同月優先）→ 同城市同月 → 同分類，排除自己、最多 6 位、理由文字。
// 2. 自製封面：只用團體色＋站內自製圖示或字母，不用 avatar_url、沒有外部圖片網址。
// 3. 推薦卡頭像不傳 avatarUrl（不顯示照片）；頁面仍是 ISR 300、不讀 cookies。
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
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n')

let failed = 0
async function check(name, fn) {
  try {
    await fn()
    console.log(`PASS ${name}`)
  } catch (err) {
    failed++
    console.log(`FAIL ${name}\n  ${err?.message ?? err}`)
  }
}

const rel = await import('../src/lib/relatedIdols.ts')
// 台北 2026-11-30 23:00
const NOW = new Date('2026-11-30T15:00:00.000Z')

const idol = (id, over = {}) => ({ id, name: id.toUpperCase(), agency: null, category: 'kpop', type: 'group', color: null, ...over })
const ev = (idolId, date, over = {}) => ({ idolId, type: 'concert', date, endDate: null, venueName: null, location: null, city: null, ...over })

await check('公司比對：切段集合相同＝同公司（順序不拘）；任一段相同＝同集團；全形斜線與 × 也切', () => {
  assert.deepEqual(rel.compareAgencies('HYBE / BigHit Music', 'BigHit Music / HYBE'), { kind: 'agency' })
  assert.deepEqual(rel.compareAgencies(' jyp  entertainment ', 'JYP Entertainment'), { kind: 'agency' })
  assert.deepEqual(rel.compareAgencies('HYBE / Pledis', 'HYBE / ADOR'), { kind: 'agency_family', label: 'HYBE' })
  assert.deepEqual(rel.compareAgencies('HYBE／Pledis', 'HYBE × Geffen Records'), { kind: 'agency_family', label: 'HYBE' })
  assert.equal(rel.compareAgencies('JYP Entertainment', 'JYP Ent'), null)
  assert.equal(rel.compareAgencies(null, 'JYP'), null)
  assert.equal(rel.compareAgencies('', ''), null)
})

await check('場館只看 venue_name；location 是城市時不當場館；開票不算演出；對到場館用場館城市', () => {
  const me = idol('me', { agency: 'A', category: null })
  const idols = [me, idol('loc', { agency: 'B', category: null }), idol('tix', { agency: 'C', category: null }), idol('en', { agency: 'D', category: null })]
  const events = [
    ev('me', '2026-12-20', { location: '台北', city: '台北' }),
    ev('me', '2026-12-21', { venueName: '臺北小巨蛋', city: 'Taipei' }),
    ev('loc', '2027-01-10', { location: '台北', city: '台北' }),
    ev('tix', '2026-12-22', { type: 'ticketing', venueName: '臺北小巨蛋', city: '台北' }),
    ev('en', '2026-12-05', { venueName: 'Taipei Arena', city: 'Taipei City' }),
  ]
  const result = rel.pickRelatedIdols({ idol: me, idols, events, now: NOW })
  assert.deepEqual(result.map((r) => [r.idol.id, r.reason]), [['en', '12 月同在臺北小巨蛋']])
})

await check('對到已知場館時用場館城市：自己在小巨蛋（city 填 Taipei）、對方不認得的場館在台北同月 → 同城市同月', () => {
  const me = idol('me', { agency: 'A', category: null })
  const idols = [me, idol('o', { agency: 'B', category: null })]
  const events = [
    ev('me', '2026-12-21', { venueName: '臺北小巨蛋', city: 'Taipei' }),
    ev('o', '2026-12-10', { venueName: 'Legacy Taipei', city: '台北' }),
  ]
  assert.deepEqual(rel.pickRelatedIdols({ idol: me, idols, events, now: NOW }).map((r) => r.reason), ['12 月同在台北'])
})

await check('進行中的跨月活動用今天的月份', () => {
  const me = idol('me', { agency: 'A', category: null })
  const idols = [me, idol('o', { agency: 'B', category: null })]
  const events = [
    ev('me', '2026-11-28', { endDate: '2026-12-02', venueName: 'Zepp New Taipei' }),
    ev('o', '2026-12-01', { venueName: 'Zepp New Taipei' }),
  ]
  const now = new Date('2026-12-01T04:00:00.000Z')
  assert.deepEqual(rel.pickRelatedIdols({ idol: me, idols, events, now }).map((r) => r.reason), ['12 月同在Zepp New Taipei'])
})

await check('排序與理由：同公司 → 同集團 → 同場館同月 → 同場館他月 → 同城市同月 → 同分類', () => {
  const me = idol('me', { agency: 'HYBE / Pledis' })
  const idols = [
    me,
    idol('samecorp', { agency: 'HYBE / Pledis' }),
    idol('family', { agency: 'HYBE / ADOR' }),
    idol('venuemonth', { agency: 'JYP', type: 'solo' }),
    idol('venueother', { agency: 'YG', type: 'solo' }),
    idol('citymonth', { agency: 'SM', type: 'solo' }),
    idol('category', { agency: 'Cube' }),
    idol('nothing', { agency: 'X', category: 'jpop', type: 'solo' }),
  ]
  const events = [
    ev('me', '2026-12-20', { venueName: 'K-ARENA 高雄巨蛋', city: '高雄' }),
    ev('me', '2026-12-05', { venueName: '臺北流行音樂中心', city: '台北' }),
    ev('venuemonth', '2026-12-27', { venueName: '高雄巨蛋', city: '高雄' }),
    ev('venueother', '2027-01-15', { venueName: 'Kaohsiung Arena', city: '高雄' }),
    ev('citymonth', '2026-12-10', { venueName: 'Legacy Taipei', city: '台北' }),
  ]
  const result = rel.pickRelatedIdols({ idol: me, idols, events, now: NOW, limit: 10 })
  assert.deepEqual(result.map((r) => [r.idol.id, r.kind, r.reason]), [
    ['samecorp', 'agency', '同公司'],
    ['family', 'agency_family', '同屬 HYBE'],
    ['venuemonth', 'venue', '12 月同在高雄巨蛋'],
    ['venueother', 'venue', '同在高雄巨蛋演出'],
    ['citymonth', 'city_month', '12 月同在台北'],
    ['category', 'category', '同為 K-Pop 團體'],
  ])
})

await check('排除自己、最多 6 位；同層依未來活動多寡再依名稱', () => {
  const me = idol('me', { agency: 'JYP' })
  const others = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id) => idol(id, { agency: 'JYP' }))
  const events = [ev('g', '2026-12-01'), ev('g', '2026-12-02'), ev('c', '2026-12-03')]
  const result = rel.pickRelatedIdols({ idol: me, idols: [me, ...others], events, now: NOW })
  assert.equal(result.length, rel.RELATED_IDOLS_LIMIT)
  assert.equal(rel.RELATED_IDOLS_LIMIT, 6)
  assert.deepEqual(result.map((r) => r.idol.id), ['g', 'c', 'a', 'b', 'd', 'e'])
  assert.ok(!result.some((r) => r.idol.id === 'me'))
})

await check('只看未來 90 天、還沒結束的活動；已結束與太遠的不算同場館', () => {
  const me = idol('me', { agency: 'A', category: null })
  const idols = [me, idol('past', { agency: 'B', category: null }), idol('far', { agency: 'C', category: null })]
  const events = [
    ev('me', '2026-12-20', { venueName: '臺北小巨蛋', city: '台北' }),
    ev('past', '2026-11-01', { venueName: '臺北小巨蛋', city: '台北' }),
    ev('far', '2027-06-01', { venueName: '臺北小巨蛋', city: '台北' }),
  ]
  assert.deepEqual(rel.pickRelatedIdols({ idol: me, idols, events, now: NOW }), [])
  assert.equal(rel.RELATED_EVENTS_WINDOW_DAYS, 90)
})

await check('沒有 agency／category 也不出錯；agency 大小寫與空白視為相同', () => {
  const me = idol('me', { agency: ' jyp  entertainment ', category: null, type: null })
  const idols = [me, idol('x', { agency: 'JYP Entertainment' }), idol('y', { agency: null })]
  const result = rel.pickRelatedIdols({ idol: me, idols, events: [], now: NOW })
  assert.deepEqual(result.map((r) => r.idol.id), ['x'])
})

await check('自製封面：只用團體色與站內圖示或字母，不用 avatar_url、沒有外部網址', () => {
  const cover = strip(read('src/app/idols/[slug]/IdolCover.tsx'))
  assert.match(cover, /getIdolMarkSrc\(slug\)/)
  assert.match(cover, /resolveIdolColor\(/)
  assert.match(cover, /aria-hidden="true"/)
  assert.doesNotMatch(cover, /avatarUrl|avatar_url/)
  assert.doesNotMatch(cover, /https?:\/\//)
  assert.doesNotMatch(cover, /'use client'/)
  const marks = read('src/lib/idolMarks.ts')
  assert.match(marks, /`\/idol-marks\/\$\{slug\}\.svg`/, '圖示必須是站內 public/idol-marks 檔案')
})

await check('推薦區塊：不傳 avatarUrl、連到 /idols/[slug]、伺服器元件；沒有推薦就不顯示', () => {
  const section = strip(read('src/app/idols/[slug]/RelatedIdolsSection.tsx'))
  assert.doesNotMatch(section, /avatarUrl/)
  assert.match(section, /grid-cols-1 gap-2 sm:grid-cols-2/, '窄螢幕要單欄')
  assert.match(section, /line-clamp-2[^"]*">\{reason\}/, '理由要能換行')
  assert.doesNotMatch(section, /'use client'/)
  assert.match(section, /href=\{`\/idols\/\$\{encodeURIComponent\(idol\.id\)\}`\}/)
  assert.match(section, /if \(related\.length === 0\) return null/)
  const related = strip(read('src/app/idols/[slug]/related.ts'))
  assert.match(related, /getActiveIdols\(\{ throwOnQueryError: true \}\)/)
  assert.match(related, /getPublishedEvents\(\{ throwOnQueryError: true \}\)/)
})

await check('頁面：接上封面與推薦、仍是 ISR 300、不讀 cookies、hero 不再有舊的直色條', () => {
  const page = strip(read('src/app/idols/[slug]/page.tsx'))
  assert.match(page, /export const revalidate = 300\b/)
  assert.doesNotMatch(page, /force-dynamic|cookies\(|next\/headers/)
  assert.match(page, /<IdolCover slug=\{idol\.id\} name=\{idol\.name\} color=\{idol\.color\} \/>/)
  assert.match(page, /<RelatedIdolsSection slug=\{idol\.id\} \/>/)
  assert.doesNotMatch(page, /inset-y-6 left-5 w-1/)
})

if (failed) {
  console.log(`\n${failed} 項失敗`)
  process.exit(1)
}
console.log('\n全部通過')
