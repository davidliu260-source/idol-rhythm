import { cache } from 'react'
import { getIdolBySlug, getIdolPastEvents, getPublishedEvents } from '@/lib/supabase/events'
import { listCurrentEvents } from '@/lib/upcomingEvents'

type IdolDetailOptions = boolean | { throwOnError?: boolean; throwOnQueryError?: boolean }

function resolveIdolDetailOptions(options: IdolDetailOptions = false) {
  if (typeof options === 'boolean') return { throwOnError: options, throwOnQueryError: false }
  return {
    throwOnError: Boolean(options.throwOnError),
    throwOnQueryError: Boolean(options.throwOnQueryError),
  }
}

export const getIdolDetail = cache(async (slug: string, options: IdolDetailOptions = false) => {
  const { throwOnError, throwOnQueryError } = resolveIdolDetailOptions(options)
  const idol = await getIdolBySlug(slug, { throwOnError, throwOnQueryError })
  if (!idol) return null

  const events = await getPublishedEvents({ throwOnError, throwOnQueryError })
  const idolEvents = events.filter(event => event.idolId === idol.id)
  const upcoming = listCurrentEvents(idolEvents)
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
  return { idol, upcoming }
})

/**
 * 藝人頁「過去的活動」：一年內已結束、最多 50 場，結束日新到舊。
 * 和 getIdolDetail 分開，分享圖（opengraph-image）不用多查一次。
 * 查詢失敗丟錯（和「即將到來」一樣），ISR 會繼續提供上一份完整頁面。
 */
export const getIdolPastEventsForPage = cache((slug: string) =>
  getIdolPastEvents(slug, { throwOnQueryError: true }))
