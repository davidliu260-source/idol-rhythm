import { getIdolMarkSrc, resolveIdolColor } from '@/lib/idolMarks'

/**
 * 藝人頁頂端的自製大圖封面（藝人主頁豐富化 PR 2）。
 * 只用團體色漸層＋自製圖示（public/idol-marks/{slug}.svg，站內檔案）或名字第一個字。
 * 不用 avatar_url、不存也不熱連任何照片。純裝飾，對螢幕閱讀器隱藏（名字在下方 h1）。
 */
export default function IdolCover({ slug, name, color }: { slug: string; name: string; color?: string | null }) {
  const accent = resolveIdolColor({ slug, color, name })
  const markSrc = getIdolMarkSrc(slug)
  const initial = (name || '?').trim().charAt(0).toUpperCase() || '?'

  return (
    <div
      aria-hidden="true"
      data-testid="idol-cover"
      className="relative -mx-5 -mt-5 mb-5 h-40 overflow-hidden"
      style={{
        background: `radial-gradient(circle at 18% 20%, ${accent}aa 0%, transparent 55%), linear-gradient(135deg, ${accent} 0%, ${accent}66 45%, #120d17 100%)`,
      }}
    >
      <div className="absolute inset-0 bg-[repeating-linear-gradient(135deg,rgba(255,255,255,0.07)_0px,rgba(255,255,255,0.07)_2px,transparent_2px,transparent_18px)]" />
      <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-b from-transparent to-[#1a1320]" />
      {markSrc ? (
        // eslint-disable-next-line @next/next/no-img-element -- 站內自製 SVG，不需最佳化
        <img
          src={markSrc}
          alt=""
          className="absolute right-6 top-1/2 h-28 w-28 -translate-y-1/2 rotate-[-6deg] rounded-[28px] opacity-95 shadow-[0_18px_50px_rgba(0,0,0,0.45)]"
        />
      ) : (
        <span className="absolute -right-2 top-1/2 -translate-y-1/2 select-none text-[150px] font-black leading-none text-white/20">
          {initial}
        </span>
      )}
    </div>
  )
}
