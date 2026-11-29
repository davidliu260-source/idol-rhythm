export const LOCATION_PENDING_LABEL = '地點待公布'
type EventLocation = { venueName?: string | null; city?: string | null; address?: string | null; location?: string | null }
export function hasAnyEventLocation(e: EventLocation): boolean {
  return [e.venueName, e.location, e.city, e.address].some(v => !!v?.trim())
}
export function getEventLocationLabel(e: EventLocation): string {
  return [e.venueName, e.location, e.city, e.address].map(v => v?.trim()).find(Boolean) || LOCATION_PENDING_LABEL
}

function normalizePlace(value: string): string {
  return value.replace(/臺/g, '台')
}

function containsPlace(outer: string, inner: string): boolean {
  return normalizePlace(outer).includes(normalizePlace(inner))
}

/** 去掉重複；其中一個已包含另一個時，留下較完整的那個。 */
function uniquePlaces(values: string[]): string[] {
  const parts: string[] = []
  for (const value of values) {
    if (!value) continue
    if (parts.some((existing) => existing === value || normalizePlace(existing) === normalizePlace(value))) continue
    const index = parts.findIndex((existing) => containsPlace(existing, value) || containsPlace(value, existing))
    if (index >= 0) {
      if (value.length > parts[index].length) parts[index] = value
      continue
    }
    parts.push(value)
  }
  return parts
}

function preferLonger(a: string, b: string): string {
  return a.length >= b.length ? a : b
}

/**
 * ICS 地點欄：優先「場地 + 一個城市」，去掉重複，也不並列出兩個不同城市。
 * 有場地欄且所在地與城市衝突時（例如官方名稱寫台北、城市歸在桃園），採用活動的城市欄。
 * 沒有場地欄時，所在地可能就是場館名，會保留所在地，再視需要加上城市。
 * 若其中一個已包含另一個（例如「桃園市龜山區」含「桃園」），留下較完整的那個。
 */
export function formatIcsLocation(e: EventLocation): string | undefined {
  const venue = e.venueName?.trim() ?? ''
  const location = e.location?.trim() ?? ''
  const city = e.city?.trim() ?? ''

  if (venue) {
    let place = city || location
    if (city && location && normalizePlace(city) !== normalizePlace(location)) {
      if (containsPlace(location, city) || containsPlace(city, location)) {
        place = preferLonger(location, city)
      } else {
        place = city
      }
    }
    const parts = uniquePlaces([venue, place])
    return parts.length ? parts.join(' / ') : undefined
  }

  const parts = uniquePlaces([location, city])
  return parts.length ? parts.join(' / ') : undefined
}
