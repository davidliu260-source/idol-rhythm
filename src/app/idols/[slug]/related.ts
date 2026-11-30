import { cache } from 'react'
import { getActiveIdols, getPublishedEvents } from '@/lib/supabase/events'
import { pickRelatedIdols } from '@/lib/relatedIdols'

/**
 * 藝人頁「你可能也喜歡」：讀全部上架藝人與未結束的公開活動，交給 pickRelatedIdols。
 * 查詢失敗丟錯（和「即將到來」一樣），ISR 會繼續提供上一份完整頁面。
 * 刻意放在獨立檔案，不改 data.ts（避免和 PR 1 衝突）；代價是頁面重新產生時多一次活動查詢（最多每 5 分鐘一次）。
 */
export const getRelatedIdolsForPage = cache(async (slug: string) => {
  const [idols, events] = await Promise.all([
    getActiveIdols({ throwOnQueryError: true }),
    getPublishedEvents({ throwOnQueryError: true }),
  ])
  const idol = idols.find((candidate) => candidate.id === slug)
  if (!idol) return []
  return pickRelatedIdols({ idol, idols, events })
})
