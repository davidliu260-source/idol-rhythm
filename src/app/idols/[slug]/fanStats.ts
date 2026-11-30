import { cache } from 'react'
import { getSupabaseClient } from '@/lib/supabase/client'
import { isFanStatsUnavailableError, parseFanStatsRows, type IdolFanStats } from '@/lib/idolFanStats'

/**
 * 讀 075 的 get_idol_fan_stats()（anon key、伺服器端，不讀登入資料，頁面仍是 ISR 300）。
 * 回 null＝讀不到（075 未貼、權限或網路問題）：藝人頁整塊不顯示，不讓整頁失敗。
 * 刻意放在獨立檔案，不改 data.ts。
 */
export const getIdolFanStatsMap = cache(async (): Promise<Map<string, IdolFanStats> | null> => {
  const client = getSupabaseClient()
  if (!client) return null
  try {
    const { data, error } = await client.rpc('get_idol_fan_stats')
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
