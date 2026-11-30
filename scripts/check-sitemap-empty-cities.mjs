// 執行方式：node scripts/check-sitemap-empty-cities.mjs
// 標準台灣城市即使目前沒有場次也要收進 sitemap；偶像、活動與海外城市規則不變。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

registerHooks({ resolve(specifier, context, nextResolve) {
  return nextResolve(specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier) ? `${specifier}.ts` : specifier, context)
} })

const { TAIWAN_CITIES, cityHref } = await import('../src/lib/cities.ts')
const { SITE_URL, buildCityMeta } = await import('../src/lib/seo/metadata.ts')
const { buildSitemapEntries } = await import('../src/lib/seo/sitemap.ts')

const root = new URL('../', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')
const now = new Date('2026-11-30T04:00:00Z')
const href = (path) => new URL(path, SITE_URL).href

const FIXED_PATHS = ['/', '/schedule', '/idols', '/cities', '/privacy', '/terms', '/disclaimer']

function urlsOf(entries) {
  return entries.map(entry => entry.url)
}

test('沒有活動時，sitemap 仍收錄全部標準台灣城市，且不含海外空城市', () => {
  // 刻意寫死名單：TAIWAN_CITIES 增減時這支要有人確認，不自動跟著過。
  assert.deepEqual([...TAIWAN_CITIES], ['台北', '新北', '桃園', '台中', '台南', '高雄', '新竹', '基隆'])
  const entries = buildSitemapEntries({ idols: [], events: [], now })
  const urls = urlsOf(entries)
  for (const path of FIXED_PATHS) {
    assert.ok(urls.includes(href(path)), `缺少固定頁 ${path}`)
  }
  for (const city of TAIWAN_CITIES) {
    const entry = entries.find(item => item.url === href(cityHref(city)))
    assert.ok(entry, `缺少空城市 ${city}`)
    assert.equal(entry.lastModified, undefined, `${city} 不該有假的 lastModified`)
    assert.equal(entry.priority, undefined, `${city} 不該另設 priority，與其他城市頁一致`)
  }
  assert.ok(!urls.includes(href(cityHref('首爾'))))
  assert.equal(entries.length, FIXED_PATHS.length + TAIWAN_CITIES.length)
  assert.equal(new Set(urls).size, urls.length)
})

test('有場次時仍收錄全部台灣城市，偶像與合格活動不變，海外城市只在有場次時出現', () => {
  const event = {
    id: 'live', title: '測試演唱會', idolName: 'Test Group', date: '2026-12-01',
    city: '台北', status: 'confirmed', description: '公開摘要', publishedAt: '2026-11-10T12:00:00Z',
  }
  const entries = buildSitemapEntries({
    idols: [{ id: 'test-group' }], now,
    events: [
      event,
      { ...event, id: 'overseas', city: '首爾', date: '2026-11-29', endDate: '2026-12-02' },
      { ...event, id: 'ended', date: '2026-11-29', city: '大阪' },
      { ...event, id: 'cancelled', city: '高雄', status: 'cancelled' },
      { ...event, id: 'empty', city: '', description: '　' },
    ],
  })
  const urls = urlsOf(entries)
  assert.ok(urls.includes(href('/idols/test-group')))
  assert.ok(urls.includes(href('/events/live')))
  assert.ok(urls.includes(href('/events/overseas')))
  assert.ok(!urls.includes(href('/events/ended')))
  assert.ok(!urls.includes(href('/events/cancelled')))
  assert.ok(!urls.includes(href('/events/empty')))
  for (const city of TAIWAN_CITIES) {
    assert.ok(urls.includes(href(cityHref(city))), `缺少台灣城市 ${city}`)
  }
  assert.ok(urls.includes(href(cityHref('首爾'))))
  assert.ok(!urls.includes(href(cityHref('大阪'))))
  assert.equal(entries.find(entry => entry.url === href('/events/live')).lastModified, event.publishedAt)
  assert.equal(new Set(urls).size, urls.length)
})

test('城市頁維持 ISR 5 分鐘、空狀態文字，且沒有 noindex、不讀 cookies／headers', () => {
  const page = read('src/app/cities/[city]/page.tsx')
  assert.match(page, /export const revalidate = 300\b/)
  assert.doesNotMatch(page, /from ['"]next\/headers['"]/)
  assert.doesNotMatch(page, /(?:^|\n)\s*(?:import\s*\{[^}]*\bcookies\b|cookies\s*\()/)
  assert.match(page, /目前沒有公開場次/)
  assert.doesNotMatch(page, /robots:\s*\{[^}]*index:\s*false/)
  assert.doesNotMatch(page, /noindex/)

  // 用執行期物件檢查，避免切片掃到後面其他函式而誤傷。
  const cityMeta = buildCityMeta('台中', 0)
  assert.equal('robots' in cityMeta, false)
})
