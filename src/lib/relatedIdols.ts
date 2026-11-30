/**
 * 藝人頁「你可能也喜歡」第一版（藝人主頁豐富化 PR 2）。純函式，只用現有資料，不需 migration：
 * 1. 同公司：agency 完全相同；或同一個集團（「HYBE / Pledis」與「HYBE / ADOR」都算 HYBE）。
 * 2. 同場館或同月：未來 90 天內，和這位藝人在同一場館、或同城市同月份有活動的其他藝人。
 * 3. 同分類：category 與 type 都相同（例如都是 K-Pop 團體），補足名額。
 * 同一層裡依未來活動多寡、再依名稱排序。每位只出現一次，標出最優先的那個理由。
 */
import { lookupVenue } from './venueAliases'
import { addDaysToKey, eventEndKey, isEventEnded, taipeiToday, toDateKey } from './taipeiDate'

export const RELATED_IDOLS_LIMIT = 6
export const RELATED_EVENTS_WINDOW_DAYS = 90

export type RelatedIdolInput = {
  id: string
  name: string
  agency?: string | null
  category?: string | null
  type?: string | null
  color?: string | null
}

export type RelatedEventInput = {
  idolId: string
  date: string
  endDate?: string | null
  venueName?: string | null
  location?: string | null
  city?: string | null
}

export type RelatedReasonKind = 'agency' | 'agency_family' | 'venue' | 'city_month' | 'category'

export type RelatedIdol<T extends RelatedIdolInput> = {
  idol: T
  kind: RelatedReasonKind
  reason: string
}

const CATEGORY_LABELS: Record<string, string> = {
  kpop: 'K-Pop',
  cpop: 'C-Pop',
  jpop: 'J-Pop',
  idol: '偶像',
  other: '其他',
}

const TIER: Record<RelatedReasonKind, number> = {
  agency: 0,
  agency_family: 1,
  venue: 2,
  city_month: 3,
  category: 4,
}

function normalizeText(value: string | null | undefined): string {
  return (value ?? '').normalize('NFKC').replace(/臺/g, '台').replace(/\s+/g, ' ').trim().toLowerCase()
}

/** 「HYBE / Pledis」→ 集團「hybe」；沒有斜線就是自己。 */
export function agencyFamily(agency: string | null | undefined): string {
  const normalized = normalizeText(agency)
  return normalized.split('/')[0].trim()
}

function agencyFamilyLabel(agency: string | null | undefined): string {
  return (agency ?? '').split('/')[0].trim()
}

type Place = { venueKey: string | null; venueLabel: string | null; cityKey: string | null; cityLabel: string | null; month: string }

function placeOf(event: RelatedEventInput): Place | null {
  const start = toDateKey(event.date)
  if (!start) return null
  const rawVenue = event.venueName?.trim() || event.location?.trim() || ''
  const group = rawVenue ? lookupVenue(rawVenue) : null
  const venueKey = group ? `alias:${group.key}` : rawVenue ? `raw:${normalizeText(rawVenue)}` : null
  const venueLabel = group ? group.zh : rawVenue || null
  const cityLabel = event.city?.trim() || group?.city || null
  return {
    venueKey,
    venueLabel,
    cityKey: cityLabel ? normalizeText(cityLabel) : null,
    cityLabel,
    month: start.slice(0, 7),
  }
}

function monthLabel(month: string): string {
  return `${Number(month.slice(5, 7))} 月`
}

/** 未來 90 天內（台北日期）還沒結束、而且在窗口內開始的活動。 */
export function eventsInWindow<T extends RelatedEventInput>(events: readonly T[], now: Date = new Date()): T[] {
  const today = taipeiToday(now)
  const last = addDaysToKey(today, RELATED_EVENTS_WINDOW_DAYS)
  return events.filter((event) => {
    const start = toDateKey(event.date)
    return start !== null && eventEndKey(event) !== null && isEventEnded(event, now) === false && start <= last
  })
}

export function pickRelatedIdols<T extends RelatedIdolInput>({
  idol,
  idols,
  events,
  now = new Date(),
  limit = RELATED_IDOLS_LIMIT,
}: {
  idol: RelatedIdolInput
  idols: readonly T[]
  events: readonly RelatedEventInput[]
  now?: Date
  limit?: number
}): RelatedIdol<T>[] {
  const windowEvents = eventsInWindow(events, now)
  const upcomingCount = new Map<string, number>()
  for (const event of windowEvents) upcomingCount.set(event.idolId, (upcomingCount.get(event.idolId) ?? 0) + 1)

  // 這位藝人的場館（含月份）、城市＋月份
  const myVenues = new Map<string, string>()
  const myVenueMonths = new Set<string>()
  const myCityMonths = new Map<string, { city: string; month: string }>()
  for (const event of windowEvents) {
    if (event.idolId !== idol.id) continue
    const place = placeOf(event)
    if (!place) continue
    if (place.venueKey && place.venueLabel) {
      myVenues.set(place.venueKey, place.venueLabel)
      myVenueMonths.add(`${place.venueKey}|${place.month}`)
    }
    if (place.cityKey && place.cityLabel) myCityMonths.set(`${place.cityKey}|${place.month}`, { city: place.cityLabel, month: place.month })
  }

  // 其他藝人：場館優先於城市＋月份；同場館時同月份優先；都取最早的一場
  const placeReason = new Map<string, { kind: 'venue' | 'city_month'; reason: string; rank: number }>()
  const orderedEvents = [...windowEvents].sort((a, b) => (toDateKey(a.date) ?? '').localeCompare(toDateKey(b.date) ?? ''))
  for (const event of orderedEvents) {
    if (event.idolId === idol.id) continue
    const place = placeOf(event)
    if (!place) continue
    let next: { kind: 'venue' | 'city_month'; reason: string; rank: number } | null = null
    if (place.venueKey && myVenues.has(place.venueKey)) {
      const venue = myVenues.get(place.venueKey)!
      next = myVenueMonths.has(`${place.venueKey}|${place.month}`)
        ? { kind: 'venue', reason: `${monthLabel(place.month)}同在${venue}`, rank: 0 }
        : { kind: 'venue', reason: `同在${venue}演出`, rank: 1 }
    } else if (place.cityKey) {
      const match = myCityMonths.get(`${place.cityKey}|${place.month}`)
      if (match) next = { kind: 'city_month', reason: `${monthLabel(match.month)}同在${match.city}`, rank: 2 }
    }
    const existing = placeReason.get(event.idolId)
    if (next && (!existing || next.rank < existing.rank)) placeReason.set(event.idolId, next)
  }

  const myAgency = normalizeText(idol.agency)
  const myFamily = agencyFamily(idol.agency)
  const candidates: (RelatedIdol<T> & { count: number })[] = []
  for (const other of idols) {
    if (other.id === idol.id) continue
    let pick: { kind: RelatedReasonKind; reason: string } | null = null
    const otherAgency = normalizeText(other.agency)
    if (myAgency && otherAgency === myAgency) {
      pick = { kind: 'agency', reason: '同公司' }
    } else if (myFamily && agencyFamily(other.agency) === myFamily && otherAgency.includes('/') && myAgency.includes('/')) {
      pick = { kind: 'agency_family', reason: `同屬 ${agencyFamilyLabel(idol.agency)}` }
    } else if (placeReason.has(other.id)) {
      const place = placeReason.get(other.id)!
      pick = { kind: place.kind, reason: place.reason }
    } else if (idol.category && idol.type && other.category === idol.category && other.type === idol.type) {
      const typeLabel = idol.type === 'group' ? '團體' : idol.type === 'solo' ? '個人歌手' : ''
      pick = { kind: 'category', reason: `同為 ${CATEGORY_LABELS[idol.category] ?? idol.category}${typeLabel ? ` ${typeLabel}` : ''}` }
    }
    if (pick) candidates.push({ idol: other, ...pick, count: upcomingCount.get(other.id) ?? 0 })
  }

  return candidates
    .sort((a, b) =>
      TIER[a.kind] - TIER[b.kind]
      || b.count - a.count
      || a.idol.name.localeCompare(b.idol.name, 'en')
      || a.idol.id.localeCompare(b.idol.id))
    .slice(0, limit)
    .map(({ idol: picked, kind, reason }) => ({ idol: picked, kind, reason }))
}
