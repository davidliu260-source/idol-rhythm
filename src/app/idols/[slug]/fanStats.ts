import { cache } from 'react'
import { getSupabaseClient } from '@/lib/supabase/client'
import { isFanStatsUnavailableError, parseFanStatsRows, type IdolFanStats } from '@/lib/idolFanStats'

/** RPC 最多等 3 秒；逾時當成讀不到，不拖住整頁（含建置時產生全部藝人頁）。 */
export const FAN_STATS_TIMEOUT_MS = 3000

/**
 * 讀 075 的 get_idol_fan_stats()（anon key、伺服器端，不讀登入資料，頁面仍是 ISR 300）。
 * 回 null＝讀不到（075 未貼、權限或網路問題）：藝人頁整塊不顯示，不讓整頁失敗。
 * 刻意放在獨立檔案，不改 data.ts。
 */
export const getIdolFanStatsMap = cache(async (): Promise<Map<string, IdolFanStats> | null> => {
  const client = getSupabaseClient()
  if (!client) return null
  try {
    const { data, error } = await client.rpc('get_idol_fan_stats').abortSignal(AbortSignal.timeout(FAN_STATS_TIMEOUT_MS))
    if (error) {
      if (!isFanStatsUnavailableError(error)) console.warn('[idol fan stats] read failed', error.code ?? 'unknown')
      return null
    }
    return parseFanStatsRows(data)
  } catch {
    console.warn('[idol fan stats] read failed', 'exception')
    return null
  }
})
