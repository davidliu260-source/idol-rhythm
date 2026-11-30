import { eventEndKey, toDateKey } from './taipeiDate'

/** 藝人頁「過去的活動」預設先列幾場，其餘收在「看更多」裡。 */
export const PAST_EVENTS_INITIAL_VISIBLE = 6

type PastEventLike = {
  id: string
  date: string
  endDate?: string | null
}

const WEEKDAYS = '日一二三四五六'

function weekdayOf(key: string): string {
  const [y, m, d] = key.split('-').map(Number)
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()]
}

function shortDate(key: string): string {
  const [, m, d] = key.split('-').map(Number)
  return `${m}/${d}（${weekdayOf(key)}）`
}

/**
 * 結束日新到舊；同一天結束的再依開始日新到舊、最後依 id，順序固定。
 * 沒有合法日期的放最後。
 */
export function sortPastEvents<T extends PastEventLike>(events: readonly T[]): T[] {
  return [...events].sort((a, b) => {
    const aEnd = eventEndKey(a) ?? ''
    const bEnd = eventEndKey(b) ?? ''
    if (aEnd !== bEnd) return bEnd.localeCompare(aEnd)
    const aStart = toDateKey(a.date) ?? ''
    const bStart = toDateKey(b.date) ?? ''
    if (aStart !== bStart) return bStart.localeCompare(aStart)
    return a.id.localeCompare(b.id)
  })
}

/**
 * 過去活動的日期文字。不用「昨天」這類相對說法，頁面快取 5 分鐘、跨日也不會錯。
 * 單日：「11/28（六）」；跨日：「11/28（六）– 11/30（一）」；跨年時加年份。
 */
export function formatPastEventDate(event: PastEventLike): string {
  const start = toDateKey(event.date)
  if (!start) return event.date
  const end = toDateKey(event.endDate ?? null)
  if (!end || end === start) return shortDate(start)
  if (start.slice(0, 4) !== end.slice(0, 4)) {
    return `${start.slice(0, 4)}/${shortDate(start)} – ${end.slice(0, 4)}/${shortDate(end)}`
  }
  return `${shortDate(start)} – ${shortDate(end)}`
}

export type PastEventMonthGroup<T> = { key: string; label: string; events: T[] }

/** 依「結束的年月」分組，保持傳入順序（請先 sortPastEvents）。 */
export function groupPastEventsByMonth<T extends PastEventLike>(events: readonly T[]): PastEventMonthGroup<T>[] {
  const groups: PastEventMonthGroup<T>[] = []
  for (const event of events) {
    const end = eventEndKey(event)
    const key = end ? end.slice(0, 7) : 'unknown'
    const label = end ? `${Number(end.slice(0, 4))} 年 ${Number(end.slice(5, 7))} 月` : '日期不明'
    const last = groups.at(-1)
    if (last && last.key === key) last.events.push(event)
    else groups.push({ key, label, events: [event] })
  }
  return groups
}
