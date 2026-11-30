// 檢查 ICS 有鐘點的台灣（UTC+8）場次改用台北時間、沒時間或非 UTC+8 場次仍為全天，以及地點不重複、快取標頭沒有被改掉。
// 執行：node scripts/check-ics-taipei-time.mjs
// 不連網、不連庫。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'

registerHooks({
  resolve(specifier, context, nextResolve) {
    return nextResolve(
      specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier) ? `${specifier}.ts` : specifier,
      context,
    )
  },
})

const { buildIcs, ICS_TIME_ZONE, ICS_TIMED_EVENT_HOURS, parseIcsClock, usesTaipeiTimeZone } = await import('../src/lib/ics/buildIcs.ts')
const { formatIcsLocation } = await import('../src/lib/eventLocation.ts')
const { PUBLIC_ICS_CACHE_HEADERS, publicIdolIcsHeaders } = await import('../src/lib/ics/publicIcsCache.ts')

const root = new URL('../', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')

function check(name, fn) {
  fn()
  console.log(`PASS ${name}`)
}

function unfold(ics) {
  return ics.replace(/\r\n /g, '')
}

/** 精簡 ICS 剖析：展開折行、檢查 BEGIN/END 成對，並拆成元件與欄位。 */
function parseIcs(ics) {
  assert.ok(ics.endsWith('\r\n'), 'ICS 應以 CRLF 結尾')
  assert.doesNotMatch(ics.replaceAll('\r\n', ''), /[\r\n]/, '除了 CRLF 不該有其他換行')
  assert.ok(ics.split('\r\n').every((line) => Buffer.byteLength(line) <= 75), '單行不應超過 75 位元組')

  const unfolded = unfold(ics)
  const lines = unfolded.replace(/\r\n$/, '').split('\r\n')
  assert.equal(lines[0], 'BEGIN:VCALENDAR')
  assert.equal(lines.at(-1), 'END:VCALENDAR')

  const stack = []
  const events = []
  const timezones = []
  let current = null
  const calendar = { properties: {}, events, timezones }

  for (const line of lines) {
    if (line.startsWith('BEGIN:')) {
      const name = line.slice(6)
      const component = { name, properties: {}, components: [] }
      stack.push(component)
      if (name === 'VEVENT') current = component
      continue
    }
    if (line.startsWith('END:')) {
      const name = line.slice(4)
      const component = stack.pop()
      assert.ok(component, `多了一個 END:${name}`)
      assert.equal(component.name, name, `END:${name} 對不到 BEGIN:${component.name}`)
      if (name === 'VEVENT') events.push(component)
      if (name === 'VTIMEZONE') timezones.push(component)
      if (stack.at(-1)) stack.at(-1).components.push(component)
      if (name === 'VCALENDAR') Object.assign(calendar, component)
      continue
    }
    const match = line.match(/^([A-Z0-9-]+)(;[^:]*)?:(.*)$/)
    assert.ok(match, `無法剖析這一行：${line}`)
    const [, name, rawParams = '', value] = match
    const params = Object.fromEntries(
      rawParams
        .split(';')
        .filter(Boolean)
        .map((part) => {
          const eq = part.indexOf('=')
          return eq === -1 ? [part, ''] : [part.slice(0, eq), part.slice(eq + 1)]
        }),
    )
    const target = stack.at(-1)
    assert.ok(target, `欄位出現在元件外：${line}`)
    target.properties[name] = { params, value, line }
  }
  assert.equal(stack.length, 0, '有元件沒有 END')
  return { unfolded, calendar, events, timezones }
}

const origin = 'https://idolrhythm.com'
const source = { level: 'official', label: '官方' }
const event = (id, overrides = {}) => ({
  id,
  idolId: 'mamamoo',
  title: '測試活動',
  date: '2026-11-29',
  status: 'confirmed',
  source,
  ...overrides,
})
const tw = (id, overrides = {}) => event(id, { countryCode: 'TW', country: '台灣', ...overrides })

check('parseIcsClock 只接受合理鐘點', () => {
  assert.deepEqual(parseIcsClock('15:00'), { hour: 15, minute: 0, second: 0 })
  assert.deepEqual(parseIcsClock(' 9:30 '), { hour: 9, minute: 30, second: 0 })
  assert.deepEqual(parseIcsClock('18:00:05'), { hour: 18, minute: 0, second: 5 })
  assert.deepEqual(parseIcsClock('00:00'), { hour: 0, minute: 0, second: 0 })
  assert.deepEqual(parseIcsClock('23:59'), { hour: 23, minute: 59, second: 0 })
  for (const invalid of [undefined, null, '', '  ', '25:00', '19:60', 'abc', '15:00:99', '3pm', '15.00']) {
    assert.equal(parseIcsClock(invalid), null, String(invalid))
  }
  assert.equal(ICS_TIME_ZONE, 'Asia/Taipei')
  assert.equal(ICS_TIMED_EVENT_HOURS, 2)
  assert.equal(usesTaipeiTimeZone({ countryCode: 'TW' }), true)
  assert.equal(usesTaipeiTimeZone({ country: '台灣' }), true)
  assert.equal(usesTaipeiTimeZone({ country: '臺灣' }), true)
  assert.equal(usesTaipeiTimeZone({ countryCode: 'HK' }), true)
  assert.equal(usesTaipeiTimeZone({ countryCode: 'SG' }), true)
  assert.equal(usesTaipeiTimeZone({ countryCode: 'MY' }), true)
  assert.equal(usesTaipeiTimeZone({ countryCode: 'MO' }), true)
  assert.equal(usesTaipeiTimeZone({ country: '澳門' }), true)
  assert.equal(usesTaipeiTimeZone({ countryCode: 'PH' }), true)
  assert.equal(usesTaipeiTimeZone({ country: '菲律賓' }), true)
  assert.equal(usesTaipeiTimeZone({ countryCode: 'TH' }), false)
  assert.equal(usesTaipeiTimeZone({ country: '泰國' }), false)
  assert.equal(usesTaipeiTimeZone({ countryCode: 'KR' }), false)
  assert.equal(usesTaipeiTimeZone({ countryCode: 'JP' }), false)
  assert.equal(usesTaipeiTimeZone({ country: '韓國' }), false)
  assert.equal(usesTaipeiTimeZone({}), false)
  assert.equal(usesTaipeiTimeZone({ country: '' }), false)
})

check('有鐘點的活動使用 TZID=Asia/Taipei，並附 VTIMEZONE（UTC+8、無夏令時間）', () => {
  const ics = buildIcs('MAMAMOO', [tw('timed', { time: '15:00', venueName: '台北小巨蛋', city: '台北' })], origin)
  const parsed = parseIcs(ics)
  assert.equal(parsed.timezones.length, 1)
  const tz = parsed.timezones[0]
  assert.equal(tz.properties.TZID.value, 'Asia/Taipei')
  const standard = tz.components.find((component) => component.name === 'STANDARD')
  assert.ok(standard, 'VTIMEZONE 應有 STANDARD')
  assert.equal(standard.properties.TZOFFSETFROM.value, '+0800')
  assert.equal(standard.properties.TZOFFSETTO.value, '+0800')
  assert.equal(standard.properties.TZNAME.value, 'CST')
  assert.doesNotMatch(parsed.unfolded, /BEGIN:DAYLIGHT/)
  assert.equal(parsed.events.length, 1)
  const { properties } = parsed.events[0]
  assert.equal(properties.UID.value, 'timed@idol-rhythm')
  assert.equal(properties.DTSTART.params.TZID, 'Asia/Taipei')
  assert.equal(properties.DTSTART.value, '20261129T150000')
  assert.equal(properties.DTEND.params.TZID, 'Asia/Taipei')
  assert.equal(properties.DTEND.value, '20261129T170000')
  assert.equal(properties.DTSTART.params.VALUE, undefined)
  assert.match(properties.DESCRIPTION.value, /時間（台北時間）：15:00/)
})

check('沒有時間、空白或無效時間維持全天 DATE；空行事曆沒有 VTIMEZONE', () => {
  const cases = [
    event('none'),
    event('blank', { time: '  ' }),
    event('bad', { time: '今晚' }),
    event('invalid', { time: '25:00' }),
  ]
  const ics = buildIcs('測試', cases, origin)
  const parsed = parseIcs(ics)
  assert.equal(parsed.timezones.length, 0)
  assert.doesNotMatch(parsed.unfolded, /Asia\/Taipei/)
  assert.equal(parsed.events.length, 4)
  for (const item of parsed.events) {
    assert.equal(item.properties.DTSTART.params.VALUE, 'DATE')
    assert.equal(item.properties.DTSTART.value, '20261129')
    assert.equal(item.properties.DTEND.params.VALUE, 'DATE')
    assert.equal(item.properties.DTEND.value, '20261130')
    assert.equal(item.properties.DTSTART.params.TZID, undefined)
  }
  const empty = parseIcs(buildIcs('測試', [], origin))
  assert.equal(empty.events.length, 0)
  assert.equal(empty.timezones.length, 0)
})

check('多日有時間：開始帶鐘點，結束為結束日翌日 00:00（不含當天之後）', () => {
  const ics = buildIcs('測試', [tw('range', { startDate: '2026-12-04', endDate: '2026-12-06', time: '18:00' })], origin)
  const { properties } = parseIcs(ics).events[0]
  assert.equal(properties.DTSTART.value, '20261204T180000')
  assert.equal(properties.DTSTART.params.TZID, 'Asia/Taipei')
  assert.equal(properties.DTEND.value, '20261207T000000')
  assert.equal(properties.DTEND.params.TZID, 'Asia/Taipei')
})

check('跨午夜的預設時長（23:00 加 2 小時到次日 01:00）', () => {
  const ics = buildIcs('測試', [tw('late', { time: '23:00' })], origin)
  const { properties } = parseIcs(ics).events[0]
  assert.equal(properties.DTSTART.value, '20261129T230000')
  assert.equal(properties.DTEND.value, '20261130T010000')
})

check('同一份行事曆可同時有帶時間與全天場次；VTIMEZONE 只出現一次', () => {
  const ics = buildIcs('測試', [tw('timed', { time: '19:00' }), event('allday')], origin)
  const parsed = parseIcs(ics)
  assert.equal(parsed.timezones.length, 1)
  assert.equal((parsed.unfolded.match(/BEGIN:VTIMEZONE/g) ?? []).length, 1)
  assert.equal(parsed.events[0].properties.DTSTART.params.TZID, 'Asia/Taipei')
  assert.equal(parsed.events[0].properties.DTSTART.value, '20261129T190000')
  assert.equal(parsed.events[1].properties.DTSTART.params.VALUE, 'DATE')
  assert.equal(parsed.events[1].properties.DTSTART.value, '20261129')
})

check('UID 穩定，不因改時間格式而換編號', () => {
  const events = [tw('ed530398-aaa1-49cc-b434-90d0b2141a07', { time: '15:00' }), event('stable-allday')]
  const first = parseIcs(buildIcs('測試', events, origin))
  const second = parseIcs(buildIcs('測試', events, origin))
  assert.deepEqual(
    first.events.map((item) => item.properties.UID.value),
    ['ed530398-aaa1-49cc-b434-90d0b2141a07@idol-rhythm', 'stable-allday@idol-rhythm'],
  )
  assert.deepEqual(
    first.events.map((item) => item.properties.UID.value),
    second.events.map((item) => item.properties.UID.value),
  )
})

check('地點去重，且不並列兩個城市（優先場地 + 城市欄）', () => {
  assert.equal(formatIcsLocation({ location: '台北', city: '台北' }), '台北')
  assert.equal(formatIcsLocation({ venueName: '林口體育館', location: '台北', city: '桃園' }), '林口體育館 / 桃園')
  assert.equal(formatIcsLocation({ venueName: '台北小巨蛋', city: '台北' }), '台北小巨蛋')
  assert.equal(formatIcsLocation({ venueName: '林口體育館', location: '桃園市龜山區', city: '桃園' }), '林口體育館 / 桃園市龜山區')
  assert.equal(formatIcsLocation({ venueName: 'Live House; Taipei', location: '台北市' }), 'Live House; Taipei / 台北市')
  assert.equal(formatIcsLocation({ location: 'Kaohsiung Arena', city: '高雄' }), 'Kaohsiung Arena / 高雄')
  assert.equal(formatIcsLocation({ venueName: '臺北流行音樂中心', city: '台北' }), '臺北流行音樂中心')
  assert.equal(formatIcsLocation({}), undefined)
  assert.equal(formatIcsLocation({ venueName: '  ', city: '' }), undefined)

  const ics = buildIcs(
    'DAY6',
    [
      event('dup', { venueName: '台北', location: '台北', city: '台北' }),
      tw('linkou', { venueName: '林口體育館', location: '台北', city: '桃園', time: '19:00' }),
    ],
    origin,
  )
  const parsed = parseIcs(ics)
  assert.equal(parsed.events[0].properties.LOCATION.value, '台北')
  assert.doesNotMatch(parsed.events[0].properties.LOCATION.value, /台北 \/ 台北/)
  assert.equal(parsed.events[1].properties.LOCATION.value, '林口體育館 / 桃園')
  assert.doesNotMatch(parsed.unfolded, /林口體育館 \/ 台北 \/ 桃園/)
})

check('日本／韓國或沒有國碼的場次即使有鐘點也維持全天，說明寫當地時間', () => {
  const overseas = [
    event('kr', { time: '18:00', countryCode: 'KR', country: '韓國' }),
    event('jp', { time: '19:00', countryCode: 'JP', country: '日本' }),
    event('unknown', { time: '15:00' }),
  ]
  const ics = buildIcs('測試', overseas, origin)
  const parsed = parseIcs(ics)
  assert.equal(parsed.timezones.length, 0)
  assert.doesNotMatch(parsed.unfolded, /TZID=Asia\/Taipei/)
  assert.equal(parsed.events.length, 3)
  for (const item of parsed.events) {
    assert.equal(item.properties.DTSTART.params.VALUE, 'DATE')
    assert.equal(item.properties.DTSTART.value, '20261129')
    assert.match(item.properties.DESCRIPTION.value, /時間（當地時間）：/)
    assert.doesNotMatch(item.properties.DESCRIPTION.value, /台北時間/)
  }
})

check('同一份行事曆中，只有台灣場帶台北時間，韓國場維持全天', () => {
  const ics = buildIcs('測試', [tw('tw-show', { time: '18:00' }), event('kr-show', { time: '18:00', countryCode: 'KR' })], origin)
  const parsed = parseIcs(ics)
  assert.equal(parsed.timezones.length, 1)
  assert.equal(parsed.events[0].properties.DTSTART.params.TZID, 'Asia/Taipei')
  assert.equal(parsed.events[0].properties.DTSTART.value, '20261129T180000')
  assert.match(parsed.events[0].properties.DESCRIPTION.value, /時間（台北時間）：18:00/)
  assert.equal(parsed.events[1].properties.DTSTART.params.VALUE, 'DATE')
  assert.equal(parsed.events[1].properties.DTSTART.value, '20261129')
  assert.match(parsed.events[1].properties.DESCRIPTION.value, /時間（當地時間）：18:00/)
})

check('公開與私人 ICS 快取標頭維持原樣，這次沒改 route 檔', () => {

  assert.equal(
    PUBLIC_ICS_CACHE_HEADERS['Cache-Control'],
    'public, s-maxage=3600, stale-while-revalidate=86400',
  )
  const headers = publicIdolIcsHeaders('mamamoo')
  assert.equal(headers['Cache-Control'], PUBLIC_ICS_CACHE_HEADERS['Cache-Control'])
  assert.equal(headers['CDN-Cache-Control'], PUBLIC_ICS_CACHE_HEADERS['CDN-Cache-Control'])
  assert.equal(headers['Vercel-CDN-Cache-Control'], PUBLIC_ICS_CACHE_HEADERS['Vercel-CDN-Cache-Control'])
  assert.match(headers['Content-Disposition'], /mamamoo\.ics/)

  const idolRoute = read('src/app/api/ics/idols/[slug]/route.ts')
  const meRoute = read('src/app/api/ics/me/[token]/route.ts')
  const cache = read('src/lib/ics/publicIcsCache.ts')
  const follows = read('src/lib/ics/followsFeed.ts')
  assert.match(idolRoute, /publicIdolIcsHeaders\(slug\)/)
  assert.match(idolRoute, /export const revalidate = 3600\b/)
  assert.match(follows, /'Cache-Control': 'private, max-age=900'/)
  assert.doesNotMatch(follows, /s-maxage/)
  // 這次只改組檔內容，不改路由與快取政策檔
  assert.doesNotMatch(idolRoute, /TZID|formatIcsLocation|parseIcsClock/)
  assert.doesNotMatch(meRoute, /TZID|formatIcsLocation|parseIcsClock/)
  assert.doesNotMatch(cache, /TZID|Asia\/Taipei/)
})

console.log('OK ICS 台北時間與地點檢查全部通過')
