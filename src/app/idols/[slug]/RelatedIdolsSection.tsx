import Link from 'next/link'
import { ChevronRight, Heart } from 'lucide-react'
import IdolAvatar from '@/components/IdolAvatar'
import { getIdolMarkSrc, resolveIdolColor } from '@/lib/idolMarks'
import { getRelatedIdolsForPage } from './related'

/**
 * 藝人頁「你可能也喜歡」。async 伺服器元件，自己讀資料，不需要 JS。
 * 每位標出推薦理由（同公司、同場館／同月、同分類）；沒有可推薦的藝人就整區不顯示。
 * 頭像只用自製圖示或團體色＋字母（不傳 avatarUrl，不顯示任何照片）。
 */
export default async function RelatedIdolsSection({ slug }: { slug: string }) {
  const related = await getRelatedIdolsForPage(slug)
  if (related.length === 0) return null

  return (
    <section
      aria-labelledby="idol-related-heading"
      className="rounded-[26px] border border-white/8 bg-white/[0.035] p-5"
    >
      <div className="mb-3 flex items-center gap-2">
        <Heart aria-hidden="true" className="h-4 w-4 text-[#ff8bc8]" />
        <h2 id="idol-related-heading" className="text-sm font-bold text-white">
          你可能也喜歡
        </h2>
      </div>
      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {related.map(({ idol, reason }) => {
          const color = resolveIdolColor({ slug: idol.id, color: idol.color, name: idol.name })
          return (
            <li key={idol.id}>
              <Link
                href={`/idols/${encodeURIComponent(idol.id)}`}
                className="flex min-h-11 items-center gap-3 rounded-[18px] border border-white/8 bg-black/10 px-3 py-3 transition-colors hover:bg-white/[0.06]"
              >
                <IdolAvatar
                  name={idol.name}
                  markSrc={getIdolMarkSrc(idol.id)}
                  color={color}
                  size="sm"
                  decorative
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-white/86">{idol.name}</p>
                  <p className="mt-0.5 line-clamp-2 text-[11px] leading-4 text-white/60">{reason}</p>
                </div>
                <ChevronRight aria-hidden="true" className="h-4 w-4 flex-shrink-0 text-white/40" />
              </Link>
            </li>
          )
        })}
      </ul>
      <p className="mt-3 text-[11px] leading-5 text-white/56">
        依同公司或同集團、未來 90 天同場館或同城市同月份演出、同分類推薦。
      </p>
    </section>
  )
}
