// 活動標題已含偶像名時，瀏覽器標題與 OG 標題不再重複加上偶像名
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
registerHooks({ resolve(specifier, context, nextResolve) {
  return nextResolve(specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier) ? `${specifier}.ts` : specifier, context)
} })

const { eventTitleWithIdol, buildEventMeta, pageMetadata } = await import('../src/lib/seo/metadata.ts')

assert.equal(eventTitleWithIdol('AAA 2026 高雄｜ITZY', 'ITZY'), 'AAA 2026 高雄｜ITZY')
assert.equal(eventTitleWithIdol('AAA 2026 高雄｜itzy', 'ITZY'), 'AAA 2026 高雄｜itzy')
assert.equal(eventTitleWithIdol('  ITZY 見面會  ', 'ITZY'), 'ITZY 見面會')
assert.equal(eventTitleWithIdol('台北小巨蛋安可場', 'MAMAMOO'), '台北小巨蛋安可場｜MAMAMOO')
assert.equal(eventTitleWithIdol('測試演唱會', 'Test Group'), '測試演唱會｜Test Group')
assert.equal(eventTitleWithIdol('只有標題', ''), '只有標題')
assert.equal(eventTitleWithIdol('', 'ITZY'), 'ITZY')
console.log('PASS eventTitleWithIdol 已含則不加、不含才加、大小寫視為相同')

const event = {
  id: 'ed530398-aaa1-49cc-b434-90d0b2141a07',
  idolName: 'ITZY',
  title: 'AAA 2026 高雄｜ITZY',
  date: '2026-12-06',
  city: '高雄',
  venueName: '高雄巨蛋',
  location: '高雄',
  displaySummaryZh: '',
  description: '測試',
}
const meta = buildEventMeta(event)
assert.equal(meta.title, 'AAA 2026 高雄｜ITZY')
assert.equal(meta.openGraph.title, 'AAA 2026 高雄｜ITZY｜星動時刻')
assert.equal(meta.twitter.title, 'AAA 2026 高雄｜ITZY｜星動時刻')
assert.doesNotMatch(meta.title, /ITZY｜ITZY/)
assert.doesNotMatch(meta.openGraph.title, /ITZY｜ITZY/)
assert.equal(buildEventMeta({ ...event, title: '測試演唱會', idolName: 'Test Group' }).title, '測試演唱會｜Test Group')
console.log('PASS buildEventMeta 標題與 OG／Twitter 不重複偶像名')

const src = readFileSync(new URL('../src/lib/seo/metadata.ts', import.meta.url), 'utf8')
assert.match(src, /eventTitleWithIdol\(event\.title, event\.idolName\)/)
assert.doesNotMatch(src, /\$\{event\.title\}｜\$\{event\.idolName\}/)
console.log('PASS 只用程式組標題，沒有改資料列')
console.log('OK 活動標題偶像名不重複檢查全部通過')
