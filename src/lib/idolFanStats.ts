/**
 * 藝人頁「站內追蹤人數與熱度」（藝人主頁豐富化 PR 4，migration 075）。
 * 資料只來自 public.get_idol_fan_stats()：資料庫已把人數捨去、少於 10 人回 NULL、熱度只回標籤。
 * 這裡再檢查一次（防呆），不合格的值一律當成沒有。
 */

/** 少於這個人數不顯示數字（和 075 一致）。 */
export const FOLLOWER_DISPLAY_MIN = 10

export type HeatTier = 'top10' | 'rising'

export interface IdolFanStats {
  /** 已捨去的站內會員追蹤人數；null＝少於 10 人（累積中） */
  followerCountRounded: number | null
  heatTier: HeatTier | null
}

export interface FanStatsRow {
  idol_slug?: unknown
  follower_count_rounded?: unknown
  heat_tier?: unknown
}

function validRoundedCount(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < FOLLOWER_DISPLAY_MIN) return null
  return value % 10 === 0 ? value : null
}

/** RPC 回傳 → 依 slug 查的表。格式不對的列略過、不對的欄位當成沒有。 */
export function parseFanStatsRows(rows: unknown): Map<string, IdolFanStats> {
  const map = new Map<string, IdolFanStats>()
  if (!Array.isArray(rows)) return map
  for (const row of rows as FanStatsRow[]) {
    if (!row || typeof row.idol_slug !== 'string' || !row.idol_slug) continue
    const followerCountRounded = validRoundedCount(row.follower_count_rounded)
    // 和 075 一致：少於 10 人（人數空白）連熱度標籤也不顯示
    const heatTier = followerCountRounded !== null && (row.heat_tier === 'top10' || row.heat_tier === 'rising') ? row.heat_tier : null
    map.set(row.idol_slug, { followerCountRounded, heatTier })
  }
  return map
}

/** 「120+ 位站內會員追蹤」；少於 10 人寫「站內追蹤人數累積中」，不出現數字。 */
export function formatFollowerLabel(stats: IdolFanStats): string {
  const count = stats.followerCountRounded
  if (count === null) return '站內追蹤人數累積中'
  return `${count.toLocaleString('en-US')}+ 位站內會員追蹤`
}

export function formatHeatLabel(tier: HeatTier | null): string | null {
  if (tier === 'top10') return '近 30 天站內熱度前 10%'
  if (tier === 'rising') return '站內熱度上升中'
  return null
}

export const HEAT_EXPLANATION = '熱度只算本站會員：近 30 天新增追蹤 ×2，加上會員對未結束活動按的「想去」×1；新增的追蹤與想去每天計入一次。'

/** 075 還沒貼（函式不存在）：藝人頁整塊不顯示、不記警告。權限錯誤（42501）不算，要記警告才查得到 GRANT 出錯。 */
export function isFanStatsUnavailableError(error: { code?: string | null; message?: string | null } | null | undefined): boolean {
  if (!error) return false
  if (error.code) return ['PGRST202', '42883'].includes(error.code)
  return /Could not find the function|function .* does not exist/i.test(error.message ?? '')
}
