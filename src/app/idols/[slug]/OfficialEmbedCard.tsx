'use client'

import { useEffect, useRef, useState } from 'react'
import { ExternalLink, Play } from 'lucide-react'
import type { EmbedTarget } from '@/lib/idolEmbeds'

/** 平台官方嵌入腳本（只在使用者點了之後才插入頁面）。 */
export const PLATFORM_SCRIPTS = {
  instagram: 'https://www.instagram.com/embed.js',
  x: 'https://platform.twitter.com/widgets.js',
} as const

declare global {
  interface Window {
    instgrm?: { Embeds?: { process?: () => void } }
    twttr?: { widgets?: { createTweet?: (id: string, el: HTMLElement, options?: Record<string, unknown>) => Promise<HTMLElement | undefined> } }
  }
}

const pending = new Map<string, Promise<void>>()

/** 同一支腳本只插一次；失敗會清掉，下次點可以重試。 */
function loadScriptOnce(src: string): Promise<void> {
  const existing = pending.get(src)
  if (existing) return existing
  const promise = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = src
    script.async = true
    script.onload = () => resolve()
    script.onerror = () => {
      pending.delete(src)
      script.remove()
      reject(new Error('script failed'))
    }
    document.body.appendChild(script)
  })
  pending.set(src, promise)
  return promise
}

type Status = 'idle' | 'loading' | 'ready' | 'failed'

/**
 * 「官方動態」單則卡片（藝人主頁豐富化 PR 6）。
 * 點擊前：只有本站自己畫的卡片（平台名稱＋按鈕＋純文字連結），不載入任何第三方腳本、iframe 或縮圖。
 * 點擊後：
 * - YouTube：官方嵌入播放器，用 youtube-nocookie.com（加強隱私模式）。
 * - Instagram：官方嵌入碼（blockquote＋embed.js）。
 * - X：官方 X for Websites（widgets.js 的 createTweet，dnt: true），不自己用 iframe 包。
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
  const containerRef = useRef<HTMLDivElement>(null)
  const startedRef = useRef(false)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  useEffect(() => {
    // 只跑一次（開發模式 StrictMode 會重跑 effect）
    if (status !== 'loading' || target.platform === 'youtube' || startedRef.current) return
    const el = containerRef.current
    if (!el) return
    startedRef.current = true
    const run = async () => {
      try {
        if (target.platform === 'instagram') {
          // 官方嵌入碼的 blockquote 由這裡用 DOM 建立（容器沒有 React 子節點，embed.js 換成 iframe 時不會和 React 衝突）
          {
            const quote = document.createElement('blockquote')
            quote.className = 'instagram-media'
            quote.setAttribute('data-instgrm-permalink', target.permalink)
            quote.setAttribute('data-instgrm-version', '14')
            quote.style.cssText = 'margin:0;max-width:540px;min-width:0;width:100%;background:#fff;border:0;border-radius:12px'
            const link = document.createElement('a')
            link.href = target.openUrl
            link.target = '_blank'
            link.rel = 'noopener noreferrer nofollow'
            link.textContent = `${idolName} 的 Instagram 官方貼文`
            quote.appendChild(link)
            el.appendChild(quote)
          }
          await loadScriptOnce(PLATFORM_SCRIPTS.instagram)
          window.instgrm?.Embeds?.process?.()
        } else {
          await loadScriptOnce(PLATFORM_SCRIPTS.x)
          const created = await window.twttr?.widgets?.createTweet?.(target.statusId, el, { dnt: true, theme: 'dark', align: 'center' })
          if (!created) throw new Error('tweet not rendered')
        }
        if (mountedRef.current) setStatus('ready')
      } catch {
        if (mountedRef.current) setStatus('failed')
      }
    }
    void run()
  }, [status, target, idolName])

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

  if (status === 'idle') {
    return (
      <div className="rounded-2xl border border-white/10 bg-black/20 p-4" style={{ borderLeftColor: accentColor, borderLeftWidth: 4 }}>
        <p className="text-sm font-semibold text-white/90">{idolName} 的 {platformLabel} 官方貼文</p>
        <p className="mt-1 text-xs leading-relaxed text-white/55">
          點了才會向 {platformLabel} 載入，載入後 {platformLabel} 可能會設定 cookie 或記錄你看過這則貼文。
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => setStatus('loading')}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-white/14 bg-white/[0.08] px-4 text-sm font-semibold text-white hover:bg-white/[0.14]"
          >
            <Play aria-hidden="true" className="h-4 w-4" />
            載入 {platformLabel} 貼文
          </button>
          {openLink}
        </div>
      </div>
    )
  }

  if (target.platform === 'youtube') {
    return (
      <div className="overflow-hidden rounded-2xl border border-white/10 bg-black">
        <iframe
          src={target.src}
          title={`${idolName} 的 YouTube 官方影片`}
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
      {/* 這個容器刻意沒有 React 子節點：嵌入內容由平台官方腳本放進來 */}
      <div ref={containerRef} className="flex justify-center [&_iframe]:max-w-full" />
      {status === 'loading' && <p className="px-2 py-2 text-xs text-white/55">載入中…</p>}
      {status === 'failed' && (
        <p className="px-2 py-2 text-xs text-white/60">載入失敗（貼文可能已刪除、改成不公開，或被瀏覽器擋下）。</p>
      )}
      <div className="px-2">{openLink}</div>
    </div>
  )
}
