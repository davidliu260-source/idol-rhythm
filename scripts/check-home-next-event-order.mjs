// 檢查首頁「下一場活動」與行事曆同一天排序：有鐘點的排在時間未定前面
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
registerHooks({ resolve(specifier, context, nextResolve) {
  return nextResolve(specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier) ? `${specifier}.ts` : specifier, context)
} })

const h = await import('../src/lib/nextEventHero.ts')
const u = await import('../src/lib/upcomingEvents.ts')
const { groupScheduleEvents } = await import('../src/lib/scheduleGroups.ts')

const NOW = new Date('2026-11-29T04:00:00.000Z') // 台北 2026-11-29 12:00
const ev = (id, extra = {}) => ({ id, date: '2026-11-29', idolId: id, ...extra })

const tbd = ev('babymonster-sg')
const taipei = ev('mamamoo-taipei', { time: '15:00' })
const later = ev('youngk-taipei', { time: '18:00' })
for (const input of [[tbd, taipei, later], [later, tbd, taipei], [taipei, later, tbd]]) {
  const frozen = input.map(e => Object.freeze({ ...e }))
  Object.freeze(frozen)
  const hero = h.selectNextEvent(frozen, NOW)
  const list = u.listUpcomingEvents(frozen, NOW)
  assert.equal(hero?.id, 'mamamoo-taipei')
  assert.deepEqual(list.map(e => e.id), ['mamamoo-taipei', 'youngk-taipei', 'babymonster-sg'])
  assert.equal(hero, list[0])
}
console.log('PASS 今天：英雄卡與接下來清單都先取 15:00，時間未定排最後')

const [day] = groupScheduleEvents([tbd, later, taipei])
assert.deepEqual(day.groups.map(g => [g.idolId, g.events[0].time ?? '']), [
  ['mamamoo-taipei', '15:00'],
  ['youngk-taipei', '18:00'],
  ['babymonster-sg', ''],
])
const [dayReversed] = groupScheduleEvents([tbd, taipei, later])
assert.equal(dayReversed.groups[0].idolId, 'mamamoo-taipei')
console.log('PASS 行事曆同一天：有鐘點的團體排在時間未定前面')

const root = new URL('..', import.meta.url)
const read = (rel) => readFileSync(new URL(rel, root), 'utf8')
const heroSrc = read('src/lib/nextEventHero.ts')
const homeSrc = read('src/app/page.tsx')
const schedulePage = read('src/app/schedule/page.tsx')
const scheduleClient = read('src/app/schedule/ScheduleClient.tsx')
assert.match(heroSrc, /listUpcomingEvents/)
assert.match(heroSrc, /selectNextEvent/)
assert.match(homeSrc, /selectNextEvent\(/)
assert.doesNotMatch(heroSrc, /台灣|Taiwan|taipeiOnly|onlyTaiwan/)
assert.doesNotMatch(homeSrc, /selectNextEvent\([\s\S]{0,200}台灣/)
assert.match(schedulePage, /listUpcomingEvents/)
assert.match(scheduleClient, /listUpcomingEvents/)
assert.match(scheduleClient, /groupScheduleEvents/)
console.log('PASS 首頁用同一套排序，沒有加上只顯示台灣場的篩選')
console.log('OK 首頁下一場與行事曆同一天排序檢查全部通過')
