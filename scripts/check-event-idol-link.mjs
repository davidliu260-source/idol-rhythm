// 活動詳情頁藝人名稱連到 /idols/[slug]；沒有 slug（UUID fallback）保持純文字
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
registerHooks({ resolve(specifier, context, nextResolve) {
  return nextResolve(specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier) ? `${specifier}.ts` : specifier, context)
} })

const { getIdolPageHref } = await import('../src/lib/idolHref.ts')

assert.equal(getIdolPageHref('aespa'), '/idols/aespa')
assert.equal(getIdolPageHref('le-sserafim'), '/idols/le-sserafim')
assert.equal(getIdolPageHref('t-o-p'), '/idols/t-o-p')
assert.equal(getIdolPageHref('  twice  '), '/idols/twice')
assert.equal(getIdolPageHref('韓國團體/示範'), `/idols/${encodeURIComponent('韓國團體/示範')}`)
assert.equal(getIdolPageHref('11111111-1111-4111-8111-111111111111'), undefined)
assert.equal(getIdolPageHref('ED530398-AAA1-49CC-B434-90D0B2141A07'), undefined)
assert.equal(getIdolPageHref(''), undefined)
assert.equal(getIdolPageHref('   '), undefined)
assert.equal(getIdolPageHref(null), undefined)
assert.equal(getIdolPageHref(undefined), undefined)
console.log('PASS getIdolPageHref：有 slug 才組 /idols/[slug]，UUID 與空值不組連結')

const root = new URL('..', import.meta.url)
const read = (rel) => readFileSync(new URL(rel, root), 'utf8')
const hero = read('src/components/EventDetailHero.tsx')
const link = read('src/components/EventIdolNameLink.tsx')
const page = read('src/app/events/[id]/page.tsx')

assert.match(hero, /import EventIdolNameLink from '@\/components\/EventIdolNameLink'/)
assert.match(hero, /idols=\{\[\{ id: event\.idolId, name: event\.idolName \}\]\}/)
assert.doesNotMatch(hero, /\{event\.idolName\}/)
console.log('PASS 活動詳情 Hero 用 EventIdolNameLink 顯示藝人名稱')

assert.match(link, /from 'next\/link'/)
assert.match(link, /getIdolPageHref/)
assert.match(link, /min-h-11 min-w-11/)
assert.match(link, /hover:underline/)
assert.match(link, /text-inherit/)
assert.match(link, /min-w-0 truncate/)
assert.match(link, /sr-only/)
assert.doesNotMatch(link, /aria-label/)
assert.match(link, /items\.map/)
assert.match(page, /<EventDetailHero event=\{event\} \/>/)
console.log('PASS 連結用 next/link、符合 T33 點擊範圍，多藝人可逐一連結')

// 整張已是活動連結的卡片，不可巢狀 <a> 連到藝人頁
const upcoming = read('src/components/UpcomingEventCard.tsx')
const latest = read('src/components/HomeLatestPublished.tsx')
const nextHero = read('src/components/HomeNextEventHero.tsx')
const personalized = read('src/components/HomePersonalized.tsx')
for (const [name, src] of [
  ['UpcomingEventCard', upcoming],
  ['HomeLatestPublished', latest],
  ['HomeNextEventHero', nextHero],
  ['HomePersonalized', personalized],
]) {
  assert.doesNotMatch(src, /href=\{\`\/idols\//)
  console.log(`PASS ${name} 沒有在活動卡片內巢狀藝人頁連結`)
}

console.log('OK 活動詳情藝人主頁連結檢查全部通過')
