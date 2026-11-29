// /calendar 轉到 /schedule；找不到的偶像或活動直接輸出全站同一份 404 畫面（不呼叫會變成空白殼的 notFound）
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const root = new URL('..', import.meta.url)
const read = (rel) => readFileSync(new URL(rel, root), 'utf8')

const config = read('next.config.mjs')
assert.match(config, /source:\s*'\/calendar'[,\s]+destination:\s*'\/schedule'[,\s]+permanent:\s*true/)
assert.doesNotMatch(config, /source:\s*'\/calendar'[\s\S]{0,200}has:\s*\[/)
console.log('PASS /calendar 永久轉到 /schedule')

const screen = read('src/components/NotFoundScreen.tsx')
assert.match(screen, /找不到頁面/)
assert.match(screen, /你要找的頁面不存在/)
assert.match(screen, /回首頁/)
assert.match(screen, /href="\/"/)

for (const rel of [
  'src/app/not-found.tsx',
  'src/app/events/[id]/not-found.tsx',
  'src/app/idols/[slug]/not-found.tsx',
]) {
  const src = read(rel)
  assert.match(src, /NotFoundScreen/)
  assert.doesNotMatch(src, /找不到頁面/)
}
console.log('PASS 全站與偶像／活動 404 共用同一份畫面')

const eventPage = read('src/app/events/[id]/page.tsx')
const idolPage = read('src/app/idols/[slug]/page.tsx')
// Next.js 15 的 notFound() 第一口 HTML 是空的 __next_error__ 殼；頁面改為直接輸出同一份 404 畫面。
assert.match(eventPage, /if \(!detail\) return <NotFoundScreen \/>/)
assert.match(idolPage, /if \(!detail\) return <NotFoundScreen \/>/)
assert.match(eventPage, /title: '找不到頁面'/)
assert.match(idolPage, /title: '找不到頁面'/)
assert.match(eventPage, /robots: \{ index: false, follow: false \}/)
assert.match(idolPage, /robots: \{ index: false, follow: false \}/)
assert.doesNotMatch(eventPage, /notFound\(/)
assert.doesNotMatch(idolPage, /notFound\(/)
assert.doesNotMatch(eventPage, /title: '活動'/)
assert.doesNotMatch(idolPage, /title: '偶像'/)
console.log('PASS 找不到的偶像或活動直接輸出全站同一份 404 畫面（不走會變成空白殼的 notFound）')

const pages = {
  'src/app/page.tsx': 300,
  'src/app/schedule/page.tsx': 300,
  'src/app/cities/page.tsx': 300,
  'src/app/cities/[city]/page.tsx': 300,
  'src/app/idols/page.tsx': 300,
  'src/app/idols/[slug]/page.tsx': 300,
}
for (const [rel, value] of Object.entries(pages)) {
  const src = read(rel)
  assert.match(src, new RegExp(`export const revalidate = ${value}`))
  assert.doesNotMatch(src, /from ['"]next\/headers['"]/)
  assert.doesNotMatch(src, /(?:^|\n)\s*(?:import\s*\{[^}]*\bcookies\b|cookies\s*\()/)
}
assert.match(read('src/app/events/[id]/page.tsx'), /export const dynamic = 'force-dynamic'/)
console.log('PASS 公開頁 ISR 5 分鐘設定仍在，沒有在這些頁讀 cookies／headers')
console.log('OK 行事曆轉址與 404 畫面檢查全部通過')
