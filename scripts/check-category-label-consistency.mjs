// 列表與活動詳情使用同一套類型名稱（getEventCategory + EVENT_CATEGORIES）
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { EVENT_CATEGORIES, getEventCategory, getEventCategoryLabel } from '../src/lib/eventCategory.ts'

assert.equal(getEventCategoryLabel({ type: 'media' }), '其他')
assert.equal(getEventCategory({ type: 'media' }), 'other')
assert.equal(getEventCategoryLabel({ type: 'media', subType: 'award' }), '演唱會')
assert.equal(getEventCategoryLabel({ type: 'concert' }), '演唱會')
assert.equal(getEventCategoryLabel({ type: 'ticketing' }), '售票')
assert.equal(getEventCategoryLabel({ type: 'brand', subType: 'popup_store' }), '快閃店')
assert.equal(EVENT_CATEGORIES.other.label, '其他')
assert.notEqual(getEventCategoryLabel({ type: 'media' }), '媒體')
console.log('PASS 媒體類型在前台共用對照表顯示為「其他」，與詳情一致')

const root = new URL('..', import.meta.url)
const read = (rel) => readFileSync(new URL(rel, root), 'utf8')
const eventCard = read('src/components/EventCard.tsx')
const track = read('src/app/schedule/ScheduleTrackCard.tsx')
const badge = read('src/components/EventTypeBadge.tsx')
const hero = read('src/components/EventDetailHero.tsx')
const atlas = read('src/app/atlas/AtlasClient.tsx')
assert.equal([...eventCard.matchAll(/variant="public"/g)].length, 2)
assert.match(track, /variant="public"/)
assert.match(badge, /getEventCategory/)
assert.match(badge, /EVENT_CATEGORIES\[category\]\.label/)
assert.match(hero, /EVENT_CATEGORIES\[category\]\.label/)
assert.match(atlas, /getEventCategoryLabel\(event\)/)
assert.doesNotMatch(eventCard, /EVENT_TYPE_LABELS/)
assert.doesNotMatch(hero, /EVENT_TYPE_LABELS/)
// 沒有新增類型
assert.deepEqual(Object.keys(EVENT_CATEGORIES).sort(), ['cafe', 'concert', 'exhibition', 'fanmeet', 'other', 'popup', 'ticket'])
console.log('PASS 城市／行程列表與詳情共用同一套標籤，沒有新增類型')
console.log('OK 類型標籤一致性檢查全部通過')
