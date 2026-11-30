// 網站文案改為點名台灣與亞洲場次；公開列表不可再用國家篩掉這些場次。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'

registerHooks({ resolve(specifier, context, nextResolve) {
  return nextResolve(specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier) ? `${specifier}.ts` : specifier, context)
} })

const {
  DEFAULT_TITLE, DEFAULT_DESCRIPTION, SITE_NAME, SITE_SCOPE_PHRASE, SITE_SCOPE_REGIONS, buildIdolMeta,
} = await import('../src/lib/seo/metadata.ts')
const { buildCityDirectory } = await import('../src/lib/cities.ts')
const { listUpcomingEvents } = await import('../src/lib/upcomingEvents.ts')
const { selectNextEvent } = await import('../src/lib/nextEventHero.ts')

const root = new URL('..', import.meta.url)
const read = (rel) => readFileSync(new URL(rel, root), 'utf8')

const REGIONS = '台灣、日本、韓國、香港、澳門、新加坡、馬來西亞、泰國、菲律賓'

assert.equal(SITE_NAME, '星動時刻 Idol Rhythm')
assert.equal(SITE_SCOPE_PHRASE, '韓流偶像行程｜台灣與亞洲場次')
assert.equal(SITE_SCOPE_REGIONS, REGIONS)
assert.equal(DEFAULT_TITLE, '星動時刻 Idol Rhythm｜韓流偶像行程｜台灣與亞洲場次')
assert.match(DEFAULT_DESCRIPTION, new RegExp(`在${REGIONS}的演唱會`))
assert.doesNotMatch(DEFAULT_TITLE, /韓流偶像台灣行程|台灣與海外場次/)
assert.doesNotMatch(DEFAULT_DESCRIPTION, /在台灣的演唱會|在台灣與海外的演唱會/)

const idolMeta = buildIdolMeta({ id: 'test-group', name: 'Test Group', koreanName: '테스트' }, 2)
assert.equal(idolMeta.title, 'Test Group 台灣與亞洲演唱會・活動行程')
assert.match(idolMeta.description, new RegExp(`在${REGIONS}的演唱會`))
assert.doesNotMatch(idolMeta.title, /台灣與海外演唱會|Test Group 台灣演唱會/)
assert.doesNotMatch(idolMeta.description, /在台灣的演唱會|在台灣與海外的演唱會/)

const copyFiles = {
  'src/app/layout.tsx': [/DEFAULT_TITLE/, /DEFAULT_DESCRIPTION/],
  'src/app/opengraph-image.tsx': [/SITE_NAME/, /SITE_SCOPE_PHRASE/],
  'src/app/_share/image.tsx': [/date: SITE_SCOPE_PHRASE/],
  'src/app/idols/[slug]/opengraph-image.tsx': [/偶像台灣與亞洲演唱會、活動行程分享預覽/, /台灣與亞洲演唱會・活動行程/],
  'src/app/idols/page.tsx': [new RegExp(`各自在${REGIONS}的演唱會`)],
  'src/app/schedule/page.tsx': [new RegExp(`在${REGIONS}與線上的偶像演唱會`)],
  'src/app/cities/page.tsx': [/台灣與亞洲城市偶像活動/, new RegExp(`${REGIONS}各地的偶像演唱會`)],
  'src/lib/legal.ts': [new RegExp(`方便你查${REGIONS}等地的場次`)],
}

const banned = [
  '韓流偶像台灣行程',
  '在台灣的演唱會',
  '各自的台灣演唱會',
  '在台灣與線上的偶像演唱會',
  '台灣各城市偶像活動',
  '方便你查台灣及相關場次',
  '方便你查台灣與海外場次',
  '偶像台灣演唱會與活動行程分享預覽',
  '台灣與海外場次',
  '台灣與海外城市偶像活動',
  '台灣與海外演唱會',
  '在台灣與海外的',
  '在台灣、海外與線上',
  '台灣與海外各地',
]

for (const [rel, patterns] of Object.entries(copyFiles)) {
  const src = read(rel)
  for (const pattern of patterns) assert.match(src, pattern, rel)
  for (const phrase of banned) {
    assert.ok(!src.includes(phrase), `${rel} 仍有舊文案「${phrase}」`)
  }
}

// 城市列表畫面仍用「台灣城市／其他城市」分組，不是把網站限成台灣場。
assert.match(read('src/app/cities/page.tsx'), /台灣城市/)
assert.match(read('src/app/cities/page.tsx'), /其他城市/)

// 法律頁只改免責開頭的場次範圍，不改個資法或「提供給台灣的使用者」。
const legal = read('src/lib/legal.ts')
assert.match(legal, /本網站主要提供給台灣的使用者/)
assert.match(legal, /你依台灣個人資料保護法可行使的權利/)
assert.match(legal, /中華民國《個人資料保護法》/)

const now = new Date('2026-11-30T06:00:00+08:00')
const events = [
  { id: 'tw', idolId: 'a', title: '台北場', date: '2026-12-05', city: '台北', status: 'confirmed', publishedAt: '2026-11-01T00:00:00Z' },
  { id: 'tokyo', idolId: 'a', title: '東京場', date: '2026-12-01', city: '東京', status: 'confirmed', publishedAt: '2026-11-01T00:00:00Z' },
  { id: 'bangkok', idolId: 'b', title: '曼谷場', date: '2026-12-10', city: '曼谷', status: 'confirmed', publishedAt: '2026-11-01T00:00:00Z' },
  { id: 'manila', idolId: 'b', title: '馬尼拉場', date: '2026-12-08', city: '馬尼拉', status: 'confirmed', publishedAt: '2026-11-01T00:00:00Z' },
]
const upcoming = listUpcomingEvents(events, now)
assert.deepEqual(upcoming.map((event) => event.id), ['tokyo', 'tw', 'manila', 'bangkok'])
assert.equal(selectNextEvent(events, now)?.id, 'tokyo')
const { taiwanCities, otherCities } = buildCityDirectory(events, now)
assert.ok(taiwanCities.some((city) => city.name === '台北' && city.count === 1))
assert.deepEqual(new Set(otherCities.map((city) => city.name)), new Set(['東京', '馬尼拉', '曼谷']))

// 公開列表查詢與 ICS 組行事曆時，不可只留下台灣場。
const publishedQuery = read('src/lib/supabase/events.ts').split('export async function getPublishedEvents')[1].split('export async function getActiveIdols')[0]
assert.match(publishedQuery, /\.eq\('is_published', true\)/)
assert.doesNotMatch(publishedQuery, /\.eq\('country'/)
assert.doesNotMatch(publishedQuery, /\.eq\('country_code'/)
assert.doesNotMatch(publishedQuery, /'TW'/)

for (const rel of [
  'src/lib/upcomingEvents.ts',
  'src/lib/nextEventHero.ts',
  'src/app/page.tsx',
  'src/app/schedule/page.tsx',
  'src/app/idols/[slug]/data.ts',
  'src/app/api/ics/idols/[slug]/route.ts',
  'src/lib/ics/followsFeed.ts',
]) {
  const src = read(rel)
  assert.doesNotMatch(src, /country(?:Code|Flag)?\s*===?\s*['"]TW['"]/)
  assert.doesNotMatch(src, /onlyTaiwan|taipeiOnly|taiwanOnly/)
}

// 公開頁 ISR 5 分鐘標記仍在；這次只改文案，不改快取或登入資料。
for (const rel of [
  'src/app/page.tsx',
  'src/app/schedule/page.tsx',
  'src/app/cities/page.tsx',
  'src/app/idols/page.tsx',
  'src/app/cities/[city]/page.tsx',
  'src/app/idols/[slug]/page.tsx',
]) {
  const src = read(rel)
  const withoutComments = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '')
  assert.match(src, /export const revalidate = 300/)
  assert.doesNotMatch(withoutComments, /\bcookies\s*\(/)
}

console.log('PASS 文案已點名台灣與亞洲場次；公開列表不會只留台灣場')
console.log('OK 範圍文案與列表檢查全部通過')
