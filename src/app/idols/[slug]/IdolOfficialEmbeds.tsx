import { Images } from 'lucide-react'
import Link from 'next/link'
import type { Idol } from '@/lib/types'
import { resolveIdolColor } from '@/lib/idolMarks'
import { EMBED_PLATFORM_LABEL, embedTarget, selectOfficialEmbeds } from '@/lib/idolEmbeds'
import { getIdolEmbedsForPage } from './embeds'
import OfficialEmbedCard from './OfficialEmbedCard'

/**
 * 藝人頁「官方動態」（藝人主頁豐富化 PR 6）。async 伺服器元件：
 * - 只顯示 078 裡、而且是該藝人 074 官方帳號名下的貼文網址。
 * - 伺服器只輸出「點一下載入」的卡片：不輸出任何第三方 iframe、腳本或縮圖；使用者點了才放平台自己網域的嵌入框。
 * - 沒有貼文（或 078 未貼、讀取失敗）就整區不顯示。
 */
export default async function IdolOfficialEmbeds({ idol }: { idol: Idol }) {
  const embeds = selectOfficialEmbeds(await getIdolEmbedsForPage(idol.id), idol)
  const cards = embeds.flatMap((embed) => {
    const target = embedTarget(embed)
    return target ? [{ id: embed.id, target, label: EMBED_PLATFORM_LABEL[embed.platform] }] : []
  })
  if (cards.length === 0) return null
  const color = resolveIdolColor({ slug: idol.id, color: idol.color, name: idol.name })

  return (
    <section aria-labelledby="official-embeds-heading" className="rounded-[26px] border border-white/8 bg-white/[0.035] p-5">
      <div className="mb-3 flex items-center gap-2">
        <Images aria-hidden="true" className="h-4 w-4 text-[#ff8bc8]" />
        <h2 id="official-embeds-heading" className="text-sm font-bold text-white">官方動態</h2>
        <span className="text-xs text-white/50">{cards.length}</span>
      </div>
      <p className="mb-3 text-xs leading-relaxed text-white/60">
        以下是本站管理員從 {idol.name} 官方帳號挑選的貼文。為了保護你的隱私，點一下才會向該平台載入；載入後平台可能會在你的瀏覽器設定 cookie。
        <Link href="/privacy" className="ml-1 underline underline-offset-2 hover:text-white">
          隱私權說明
        </Link>
      </p>
      <ul className="space-y-3">
        {cards.map((card) => (
          <li key={card.id}>
            <OfficialEmbedCard target={card.target} platformLabel={card.label} idolName={idol.name} accentColor={color} />
          </li>
        ))}
      </ul>
      <p className="mt-3 text-[11px] leading-snug text-white/45">
        圖片與影片由各平台直接顯示，本站不儲存也不轉載；貼文被刪除或改成不公開時，這裡也會跟著失效。
      </p>
    </section>
  )
}
