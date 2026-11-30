'use client'

import { useEffect, useRef, useState } from 'react'
import { ExternalLink, Play } from 'lucide-react'
import { X_INLINE_EMBED, readEmbedHeight, type EmbedTarget } from '@/lib/idolEmbeds'

type Status = 'idle' | 'loading' | 'ready' | 'slow'

/** 沒收到平台高度訊息前的預設高度（px）。 */
const DEFAULT_HEIGHT = { instagram: 640, x: 560 } as const
/** 這麼久都沒收到高度訊息，就提示可以改到平台看（不會一直轉圈）。 */
export const EMBED_SLOW_MS = 10_000

/** 平台嵌入框的權限：可以跑它自己的程式、保有它自己網域的身分、另開新分頁；不能把本站頁面導走、不能自動下載。 */
const FRAME_SANDBOX = 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox'

/**
 * 「官方動態」單則卡片（藝人主頁豐富化 PR 6）。
 * 點擊前：只有本站自己畫的卡片（平台名稱＋按鈕＋純文字連結），不載入任何第三方腳本、iframe 或縮圖。
 * 點擊後：放一個平台自己網域的嵌入框（iframe）。本站頁面裡**不插入任何第三方 <script>**，
 * 平台的程式只在它自己的網域裡執行，讀不到本站的 cookie、localStorage 或登入狀態。
 * - YouTube：youtube-nocookie.com（加強隱私模式）官方播放器。
 * - Instagram：官方嵌入頁（/embed/captioned/）。
 * - X：官方嵌入頁（platform.twitter.com/embed/Tweet.html，dnt=true）。
 * IG／X 的高度由平台嵌入框用 postMessage 告知；只接受該平台網域、而且來自這個 iframe 的訊息，只讀一個數字。
 */
export default function OfficialEmbedCard({
  target,
  platformLabel,
  idolName,
  accentColor,
}: {
  target: EmbedTarget
  platformLabel: string
  idolName: string
  accentColor: string
}) {
  const [status, setStatus] = useState<Status>('idle')
  const [height, setHeight] = useState<number | null>(null)
  const frameRef = useRef<HTMLIFrameElement>(null)
  const started = status !== 'idle'
  const { platform, origin } = target

  useEffect(() => {
    if (!started || platform === 'youtube') return
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== origin) return
      if (!frameRef.current || event.source !== frameRef.current.contentWindow) return
      const next = readEmbedHeight(platform, event.data)
      if (next === null) return
      setHeight(next)
      setStatus('ready')
    }
    window.addEventListener('message', onMessage)
    const timer = window.setTimeout(() => {
      setStatus((current) => (current === 'loading' ? 'slow' : current))
    }, EMBED_SLOW_MS)
    return () => {
      window.removeEventListener('message', onMessage)
      window.clearTimeout(timer)
    }
  }, [started, platform, origin])

  const openLink = (
    <a
      href={target.openUrl}
      target="_blank"
      rel="noopener noreferrer nofollow"
      className="inline-flex min-h-11 items-center gap-1 text-xs font-semibold text-white/70 underline underline-offset-2 hover:text-white"
    >
      到 {platformLabel} 看這則
      <ExternalLink aria-hidden="true" className="h-3 w-3" />
      <span className="sr-only">（另開新分頁）</span>
    </a>
  )

  // X 嵌入暫停時（X_INLINE_EMBED = false）只給連結，不提供載入按鈕
  const canLoad = platform !== 'x' || X_INLINE_EMBED

  if (status === 'idle' || !canLoad) {
    return (
      <div className="rounded-2xl border border-white/10 bg-black/20 p-4" style={{ borderLeftColor: accentColor, borderLeftWidth: 4 }}>
        <p className="text-sm font-semibold text-white/90">{idolName} 的 {platformLabel} 貼文</p>
        {canLoad && (
          <p className="mt-1 text-xs leading-relaxed text-white/55">
            點了才會向 {platformLabel} 載入，載入後 {platformLabel} 可能會設定 cookie 或記錄你看過這則貼文。
          </p>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-3">
          {canLoad && (
            <button
              type="button"
              onClick={() => setStatus('loading')}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-white/14 bg-white/[0.08] px-4 text-sm font-semibold text-white hover:bg-white/[0.14]"
            >
              <Play aria-hidden="true" className="h-4 w-4" />
              載入 {platformLabel} 貼文
            </button>
          )}
          {openLink}
        </div>
      </div>
    )
  }

  // YouTube 刻意不加 sandbox：避免播放器、全螢幕出問題；內容在 youtube-nocookie.com（跨網域），本來就讀不到本站資料
  if (platform === 'youtube') {
    return (
      <div className="overflow-hidden rounded-2xl border border-white/10 bg-black">
        <iframe
          src={target.src}
          title={`${idolName} 的 YouTube 影片`}
          className="aspect-video w-full"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          referrerPolicy="strict-origin-when-cross-origin"
          allowFullScreen
        />
        <div className="px-3">{openLink}</div>
      </div>
    )
  }

  return (
    <div className="rounded-2xl border border-white/10 bg-black/20 p-2">
      <div className="flex justify-center">
        <iframe
          ref={frameRef}
          src={target.src}
          title={`${idolName} 的 ${platformLabel} 貼文`}
          className={`w-full max-w-[550px] rounded-xl border-0 ${platform === 'x' ? 'bg-black' : 'bg-white'}`}
          style={{ height: height ?? DEFAULT_HEIGHT[platform] }}
          sandbox={FRAME_SANDBOX}
          referrerPolicy="strict-origin-when-cross-origin"
        />
      </div>
      {status === 'slow' && (
        <p className="px-2 pt-2 text-xs text-white/60">看不到內容嗎？貼文可能已刪除、改成不公開，或被瀏覽器的追蹤保護擋下，可以改到 {platformLabel} 看。</p>
      )}
      <div className="px-2">{openLink}</div>
    </div>
  )
}
