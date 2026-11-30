import { Flame, Users } from 'lucide-react'
import { formatFollowerLabel, formatHeatLabel, HEAT_EXPLANATION } from '@/lib/idolFanStats'
import { getIdolFanStatsMap } from './fanStats'

/**
 * 藝人頁「站內追蹤人數與熱度」（藝人主頁豐富化 PR 4）。async 伺服器元件、不需要 JS。
 * - 人數只算站內登入會員，少於 10 人寫「累積中」，10 人以上顯示捨去後的「N+」。
 * - 熱度只顯示相對標籤（前 10%／上升中），不顯示分數；沒有標籤就不顯示。
 * - 075 未貼或讀取失敗：整塊不顯示。
 */
export default async function IdolFanStats({ slug }: { slug: string }) {
  const map = await getIdolFanStatsMap()
  const stats = map?.get(slug)
  if (!stats) return null
  const heat = formatHeatLabel(stats.heatTier)

  return (
    <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-white/70">
      <span className="inline-flex items-center gap-1.5">
        <Users aria-hidden="true" className="h-3.5 w-3.5" />
        {formatFollowerLabel(stats)}
      </span>
      {heat && (
        <span
          className="inline-flex items-center gap-1 rounded-full border border-[#ff6cb7]/28 bg-[#ff4ca1]/12 px-2.5 py-1 font-semibold text-[#ffb3da]"
          title={HEAT_EXPLANATION}
        >
          <Flame aria-hidden="true" className="h-3.5 w-3.5" />
          {heat}
        </span>
      )}
      {heat && <p className="w-full text-[11px] leading-snug text-white/50">{HEAT_EXPLANATION}</p>}
    </div>
  )
}
