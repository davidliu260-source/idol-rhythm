import Link from 'next/link'
import { ChevronDown, ChevronRight, History, MapPin } from 'lucide-react'
import type { Event } from '@/lib/types'
import { getEventLocationLabel } from '@/lib/eventLocation'
import { IDOL_PAST_EVENTS_LIMIT } from '@/lib/supabase/events'
import {
  PAST_EVENTS_INITIAL_VISIBLE,
  formatPastEventDate,
  groupPastEventsByMonth,
} from '@/lib/idolPastEvents'

/**
 * 藝人頁「過去的活動」。伺服器元件、不需要 JS：
 * 先列最近 6 場，其餘收在原生 <details>「看更多」裡。沒有過去活動就整區不顯示。
 * 每列連到既有的活動詳情頁；不放收藏／提醒按鈕（活動已結束）。
 */
export default function PastEventsSection({ events, idolName }: { events: Event[]; idolName: string }) {
  if (events.length === 0) return null
  const visible = events.slice(0, PAST_EVENTS_INITIAL_VISIBLE)
  const hidden = events.slice(PAST_EVENTS_INITIAL_VISIBLE)
  // 「看更多」的第一組若和上面最後一組同月，標題加「（續）」
  const lastVisibleMonth = groupPastEventsByMonth(visible).at(-1)?.key

  return (
    <section
      aria-labelledby="idol-past-events-heading"
      className="rounded-[26px] border border-white/8 bg-white/[0.035] p-5"
    >
      <div className="mb-3 flex items-center gap-2">
        <History aria-hidden="true" className="h-4 w-4 text-[#ff8bc8]" />
        <h2 id="idol-past-events-heading" className="text-sm font-bold text-white">
          過去的活動
        </h2>
        <span className="text-xs font-medium text-[#ff8bc8]" aria-label={`共 ${events.length} 場`}>
          {events.length}
        </span>
      </div>

      <PastEventGroups events={visible} />

      {hidden.length > 0 && (
        <details className="group mt-3">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-center gap-1 rounded-xl border border-white/12 px-4 text-sm font-semibold text-white/80 hover:bg-white/10 [&::-webkit-details-marker]:hidden">
            <span className="group-open:hidden">看更多過去的活動（還有 {hidden.length} 場）</span>
            <span className="hidden group-open:inline">收起</span>
            <ChevronDown aria-hidden="true" className="h-4 w-4 transition-transform group-open:rotate-180" />
          </summary>
          <div className="mt-3">
            <PastEventGroups events={hidden} continuedMonth={lastVisibleMonth} />
          </div>
        </details>
      )}

      <p className="mt-3 text-[11px] leading-5 text-white/56">
        列出 {idolName} 一年內已結束的公開活動，最多 {IDOL_PAST_EVENTS_LIMIT} 場。
      </p>
    </section>
  )
}

function PastEventGroups({ events, continuedMonth }: { events: Event[]; continuedMonth?: string }) {
  return (
    <div className="space-y-4">
      {groupPastEventsByMonth(events).map((group, index) => (
        <div key={group.key}>
          <h3 className="mb-2 text-[11px] font-semibold tracking-[0.18em] text-white/60">
            {group.label}
            {index === 0 && group.key === continuedMonth ? '（續）' : ''}
          </h3>
          <ul className="space-y-2">
            {group.events.map((event) => (
              <li key={event.id}>
                <Link
                  href={`/events/${event.id}`}
                  className="flex min-h-11 items-center gap-3 rounded-[18px] border border-white/8 bg-black/10 px-4 py-3 transition-colors hover:bg-white/[0.06]"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-white/56">
                      {formatPastEventDate(event)}
                      <span className="ml-2 rounded-full border border-white/12 px-1.5 py-0.5 text-[10px] text-white/60">
                        已結束
                      </span>
                    </p>
                    <p className="mt-1 line-clamp-2 text-sm font-semibold text-white/80">{event.title}</p>
                    <p className="mt-1 flex items-center gap-1 truncate text-xs text-white/56">
                      <MapPin aria-hidden="true" className="h-3 w-3 flex-shrink-0" />
                      <span className="truncate">{getEventLocationLabel(event)}</span>
                    </p>
                  </div>
                  <ChevronRight aria-hidden="true" className="h-4 w-4 flex-shrink-0 text-white/40" />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  )
}
