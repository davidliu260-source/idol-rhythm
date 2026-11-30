import type { Event } from '@/lib/types'
import { formatIcsLocation } from '../eventLocation'
import { regionByCode, regionByCountryName } from '../regions'
import { UTC_PLUS_8_COUNTRY_CODES } from '../timeZones'

function escapeText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n')
}

function foldLine(line: string): string {
  const chunks: string[] = []
  let chunk = ''
  let octets = 0

  for (const character of line) {
    const size = new TextEncoder().encode(character).length
    if (octets + size > 75) {
      chunks.push(chunk)
      chunk = ` ${character}`
      octets = 1 + size
    } else {
      chunk += character
      octets += size
    }
  }
  chunks.push(chunk)
  return chunks.join('\r\n')
}

function compactDate(date: string): string {
  return date.replace(/-/g, '')
}

function addCalendarDays(date: string, days: number): string {
  const parsed = new Date(`${date}T00:00:00Z`)
  parsed.setUTCDate(parsed.getUTCDate() + days)
  return parsed.toISOString().slice(0, 10)
}

function pad2(value: number): string {
  return String(value).padStart(2, '0')
}

export const ICS_TIME_ZONE = 'Asia/Taipei'
export const ICS_TIMED_EVENT_HOURS = 2

const TAIPEI_VTIMEZONE = [
  'BEGIN:VTIMEZONE',
  `TZID:${ICS_TIME_ZONE}`,
  'BEGIN:STANDARD',
  'TZOFFSETFROM:+0800',
  'TZOFFSETTO:+0800',
  'TZNAME:CST',
  'DTSTART:19700101T000000',
  'END:STANDARD',
  'END:VTIMEZONE',
] as const

export type IcsClock = { hour: number; minute: number; second: number }

/** 接受 HH:mm、H:mm 或 HH:mm:ss。無效或空白回 null，該場改當全天。 */
export function parseIcsClock(time?: string | null): IcsClock | null {
  const raw = time?.trim()
  if (!raw) return null
  const match = raw.match(/^([01]?\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/)
  if (!match) return null
  return { hour: Number(match[1]), minute: Number(match[2]), second: Number(match[3] ?? 0) }
}

/**
 * 事件時間欄是場地當地鐘點。只有 UTC+8 且無夏令時間的地區，才標成台北時區。
 * 哪些地區是 UTC+8 由 src/lib/timeZones.ts 的同一張表決定（日韓 +9、泰國 +7 → 改當全天）。
 */
export function usesTaipeiTimeZone(event: { countryCode?: string | null; country?: string | null }): boolean {
  const region = regionByCode(event.countryCode) ?? regionByCountryName(event.country)
  return region !== null && UTC_PLUS_8_COUNTRY_CODES.has(region.code)
}

function formatDateTime(date: string, clock: IcsClock): string {
  return `${compactDate(date)}T${pad2(clock.hour)}${pad2(clock.minute)}${pad2(clock.second)}`
}

function addHours(date: string, clock: IcsClock, hours: number): { date: string; clock: IcsClock } {
  let hour = clock.hour + hours
  let dayOffset = 0
  while (hour >= 24) {
    hour -= 24
    dayOffset += 1
  }
  while (hour < 0) {
    hour += 24
    dayOffset -= 1
  }
  return {
    date: dayOffset === 0 ? date : addCalendarDays(date, dayOffset),
    clock: { hour, minute: clock.minute, second: clock.second },
  }
}

function eventStartDate(event: Event): string {
  return event.startDate ?? event.date
}

function eventEndDate(event: Event, start: string): string {
  return event.endDate && event.endDate < start ? start : event.endDate ?? start
}

function startAndEndLines(event: Event): string[] {
  const start = eventStartDate(event)
  const endDate = eventEndDate(event, start)
  const clock = parseIcsClock(event.time)
  if (!clock || !usesTaipeiTimeZone(event)) {
    return [
      `DTSTART;VALUE=DATE:${compactDate(start)}`,
      `DTEND;VALUE=DATE:${compactDate(addCalendarDays(endDate, 1))}`,
    ]
  }
  const startStamp = formatDateTime(start, clock)
  const timedEnd = addHours(start, clock, ICS_TIMED_EVENT_HOURS)
  const endStamp = endDate > start
    ? formatDateTime(addCalendarDays(endDate, 1), { hour: 0, minute: 0, second: 0 })
    : formatDateTime(timedEnd.date, timedEnd.clock)
  return [
    `DTSTART;TZID=${ICS_TIME_ZONE}:${startStamp}`,
    `DTEND;TZID=${ICS_TIME_ZONE}:${endStamp}`,
  ]
}

const calendarAlarms = [
  { setting: 'day_before', trigger: '-P1D', label: '明天' },
  { setting: 'week_before', trigger: '-P7D', label: '一週後' },
] as const

export function buildIcs(
  idolName: string,
  events: Event[],
  origin: string,
  options?: { calendarName?: string; alarms?: readonly ('day_before' | 'week_before')[] },
): string {
  const alarms = calendarAlarms.filter(({ setting }) => options?.alarms?.includes(setting))
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Idol Rhythm//ZH-TW',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeText(options?.calendarName ?? `${idolName} 行程｜星動時刻`)}`,
  ]

  if (events.some((event) => parseIcsClock(event.time) && usesTaipeiTimeZone(event))) {
    lines.push(...TAIPEI_VTIMEZONE)
  }

  for (const event of events) {
    const location = formatIcsLocation(event)
    const description = [
      event.time
        ? (parseIcsClock(event.time) && usesTaipeiTimeZone(event)
          ? `時間（台北時間）：${event.time}`
          : `時間（當地時間）：${event.time}`)
        : undefined,
      location ? `地點：${location}` : undefined,
      `來源等級：${event.source.level === 'official' ? '官方' : '媒體'}`,
      `來源名稱：${event.source.label}`,
      `活動頁：${origin}/events/${event.id}`,
    ]
      .filter(Boolean)
      .join('\n')

    lines.push(
      'BEGIN:VEVENT',
      `UID:${event.id}@idol-rhythm`,
      `DTSTAMP:${stamp}`,
      ...startAndEndLines(event),
      `SUMMARY:${escapeText(event.title)}`,
      ...(location ? [`LOCATION:${escapeText(location)}`] : []),
      `DESCRIPTION:${escapeText(description)}`,
      `URL:${origin}/events/${event.id}`,
      `STATUS:${event.status === 'confirmed' ? 'CONFIRMED' : 'TENTATIVE'}`,
    )
    for (const { trigger, label } of alarms) {
      lines.push(
        'BEGIN:VALARM',
        'ACTION:DISPLAY',
        `TRIGGER:${trigger}`,
        `DESCRIPTION:${escapeText(`${label}：${event.title}`)}`,
        'END:VALARM',
      )
    }
    lines.push('END:VEVENT')
  }

  lines.push('END:VCALENDAR')
  return `${lines.map(foldLine).join('\r\n')}\r\n`
}
