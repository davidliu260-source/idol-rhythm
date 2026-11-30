'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { ExternalLink, Loader2 } from 'lucide-react'
import { EMBED_PLATFORM_LABEL, normalizeIdolEmbedInput, type EmbedPlatform } from '@/lib/idolEmbeds'
import { createIdolEmbed, deleteIdolEmbed, updateIdolEmbed } from './embedsActions'

export interface AdminEmbed {
  id: string
  platform: EmbedPlatform
  postUrl: string
  sortOrder: string
  isActive: boolean
}

// text-base（16px）避免 iOS Safari 對焦時放大畫面；桌機維持 text-sm
const inputCls =
  'w-full rounded-xl border border-card-border bg-bg px-3 py-2.5 text-base sm:text-sm text-text-base placeholder:text-muted/40 focus:outline-none focus:border-violet-500/60 transition-colors'

const PLACEHOLDER: Record<EmbedPlatform, string> = {
  instagram: 'https://www.instagram.com/twicetagram/p/貼文代碼/',
  youtube: 'https://www.youtube.com/watch?v=影片ID',
  x: 'https://x.com/JYPETWICE/status/數字',
}

/**
 * 後台「官方動態」編輯（藝人主頁豐富化 PR 6）。後台只顯示網址，不載入任何嵌入內容。
 * 新增時伺服器會確認是 074 官方帳號名下的貼文；已加的只能改順序、上架或刪除（網址要改就刪掉重加）。
 */
export default function EmbedsEditor({ idolId, embeds, available }: { idolId: string; embeds: AdminEmbed[]; available: EmbedPlatform[] }) {
  return (
    <div className="flex flex-col gap-4">
      {embeds.length === 0 && <p className="text-xs text-muted">還沒有官方貼文。</p>}
      {embeds.map((embed) => (
        <ExistingEmbed key={embed.id} idolId={idolId} embed={embed} />
      ))}
      {available.length > 0 ? (
        <NewEmbedForm idolId={idolId} available={available} />
      ) : (
        <p className="rounded-xl bg-card border border-card-border px-4 py-4 text-xs text-amber-300/90">
          這位藝人還沒填任何官方 Instagram／YouTube／X 帳號。請先在「編輯偶像資料」的官方社群連結填好，才能加貼文。
        </p>
      )}
    </div>
  )
}

function NewEmbedForm({ idolId, available }: { idolId: string; available: EmbedPlatform[] }) {
  const router = useRouter()
  const [platform, setPlatform] = useState<EmbedPlatform>(available[0])
  const [postUrl, setPostUrl] = useState('')
  const [sortOrder, setSortOrder] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setNotice(null)
    const input = { platform, postUrl, sortOrder, isActive: true }
    const check = normalizeIdolEmbedInput(input)
    if ('error' in check) {
      setError(check.error)
      return
    }
    setBusy(true)
    try {
      const result = await createIdolEmbed(idolId, input)
      if ('error' in result) setError(result.error)
      else {
        setNotice('已新增（前台最多 5 分鐘內更新）。')
        setPostUrl('')
        setSortOrder('')
        router.refresh()
      }
    } catch {
      setError('儲存失敗，請稍後再試。')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="rounded-xl bg-card border border-card-border px-4 py-4 flex flex-col gap-3">
      <p className="text-xs font-semibold text-muted uppercase tracking-wide">新增官方貼文</p>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="embed-new-platform" className="text-xs font-medium text-muted">平台</label>
        <select id="embed-new-platform" value={platform} onChange={(e) => setPlatform(e.target.value as EmbedPlatform)} className={inputCls}>
          {available.map((p) => (
            <option key={p} value={p}>{EMBED_PLATFORM_LABEL[p]}</option>
          ))}
        </select>
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="embed-new-url" className="text-xs font-medium text-muted">貼文網址（只收官方帳號本人發的）</label>
        <input id="embed-new-url" required value={postUrl} onChange={(e) => setPostUrl(e.target.value)} placeholder={PLACEHOLDER[platform]} className={inputCls} autoComplete="off" inputMode="url" />
        {platform === 'instagram' && (
          <p className="text-[11px] text-muted leading-snug">IG 請用電腦版打開貼文，複製網址列（要有帳號名稱，例如 instagram.com/帳號/p/代碼/）。</p>
        )}
        {platform === 'youtube' && (
          <p className="text-[11px] text-muted leading-snug">按新增時會向 YouTube 官方確認這支影片是官方頻道上傳的。</p>
        )}
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="embed-new-sort" className="text-xs font-medium text-muted">順序（數字小的在前，可留空）</label>
        <input id="embed-new-sort" value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} inputMode="numeric" placeholder="0" className={inputCls} autoComplete="off" />
      </div>
      {error && <p role="alert" className="text-xs text-rose-300">{error}</p>}
      {notice && <p role="status" className="text-xs text-emerald-300">{notice}</p>}
      <button type="submit" disabled={busy} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 text-sm font-semibold text-white disabled:opacity-60">
        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
        新增
      </button>
    </form>
  )
}

function ExistingEmbed({ idolId, embed }: { idolId: string; embed: AdminEmbed }) {
  const router = useRouter()
  const [sortOrder, setSortOrder] = useState(embed.sortOrder)
  const [isActive, setIsActive] = useState(embed.isActive)
  const [busy, setBusy] = useState<'save' | 'delete' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  async function handleSave(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setNotice(null)
    setBusy('save')
    try {
      const result = await updateIdolEmbed(idolId, embed.id, { sortOrder, isActive })
      if ('error' in result) setError(result.error)
      else {
        setNotice('已儲存（前台最多 5 分鐘內更新）。')
        router.refresh()
      }
    } catch {
      setError('儲存失敗，請稍後再試。')
    } finally {
      setBusy(null)
    }
  }

  async function handleDelete() {
    if (!window.confirm('確定刪除這則貼文？')) return
    setError(null)
    setBusy('delete')
    try {
      const result = await deleteIdolEmbed(idolId, embed.id)
      if ('error' in result) setError(result.error)
      else router.refresh()
    } catch {
      setError('刪除失敗，請稍後再試。')
    } finally {
      setBusy(null)
    }
  }

  const id = (key: string) => `embed-${embed.id}-${key}`
  return (
    <form onSubmit={handleSave} className="rounded-xl bg-card border border-card-border px-4 py-4 flex flex-col gap-3">
      <p className="text-xs font-semibold text-muted uppercase tracking-wide">
        {EMBED_PLATFORM_LABEL[embed.platform]}
        {!embed.isActive && <span className="ml-2 text-amber-300/90">（已下架，前台不顯示）</span>}
      </p>
      <a href={embed.postUrl} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 break-all text-xs text-violet-300 underline underline-offset-2">
        {embed.postUrl}
        <ExternalLink aria-hidden="true" className="h-3 w-3 flex-shrink-0" />
      </a>
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1.5">
          <label htmlFor={id('sort')} className="text-xs font-medium text-muted">順序</label>
          <input id={id('sort')} value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} inputMode="numeric" className={`${inputCls} w-24`} autoComplete="off" />
        </div>
        <label htmlFor={id('active')} className="inline-flex min-h-11 items-center gap-2 text-sm text-text-base">
          <input id={id('active')} type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} className="h-4 w-4" />
          上架
        </label>
      </div>
      {error && <p role="alert" className="text-xs text-rose-300">{error}</p>}
      {notice && <p role="status" className="text-xs text-emerald-300">{notice}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={busy !== null} className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 text-sm font-semibold text-white disabled:opacity-60">
          {busy === 'save' && <Loader2 className="h-4 w-4 animate-spin" />}
          儲存
        </button>
        <button type="button" onClick={handleDelete} disabled={busy !== null} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-rose-500/40 px-4 text-sm font-semibold text-rose-300 disabled:opacity-60">
          {busy === 'delete' && <Loader2 className="h-4 w-4 animate-spin" />}
          刪除
        </button>
      </div>
    </form>
  )
}

