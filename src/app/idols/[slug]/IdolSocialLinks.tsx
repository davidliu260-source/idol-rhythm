import { ExternalLink, Globe, Instagram, Twitter, Youtube, type LucideIcon } from 'lucide-react'
import type { Idol } from '@/lib/types'
import { listIdolSocialLinks, type SocialPlatform } from '@/lib/socialLinks'

const ICONS: Record<SocialPlatform, LucideIcon> = {
  instagram: Instagram,
  youtube: Youtube,
  x: Twitter,
  official_site: Globe,
}

/**
 * 藝人頁「官方連結」（藝人主頁豐富化 PR 3）。伺服器元件、純連結：
 * 不嵌入、不抓粉絲數、不放平台 logo 圖檔（用通用圖示＋平台名稱）。
 * 只顯示通過網域檢查的網址；一個都沒有（或 074 還沒貼）就整區不顯示。
 */
export default function IdolSocialLinks({ idol }: { idol: Idol }) {
  const links = listIdolSocialLinks(idol)
  if (links.length === 0) return null

  return (
    <nav aria-label={`${idol.name} 官方連結`} className="rounded-[26px] border border-white/8 bg-white/[0.035] px-5 py-4">
      <p className="mb-2 text-[11px] font-semibold tracking-[0.18em] text-white/60">官方連結</p>
      <ul className="flex flex-wrap gap-2">
        {links.map(({ platform, label, url }) => {
          const Icon = ICONS[platform]
          return (
            <li key={platform}>
              <a
                href={url}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-white/12 bg-black/10 px-4 text-sm font-semibold text-white/86 transition-colors hover:bg-white/[0.08]"
              >
                <Icon aria-hidden="true" className="h-4 w-4" />
                {label}
                <ExternalLink aria-hidden="true" className="h-3 w-3 text-white/56" />
                <span className="sr-only">（另開新分頁）</span>
              </a>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
