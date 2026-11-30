'use client'

import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { SOCIAL_PLATFORMS, normalizeSocialUrl } from '@/lib/socialLinks'
import { updateIdolSocialLinks, type SocialLinksFormValues } from './socialLinksActions'

// text-base（16px）避免 iOS Safari 對焦時放大畫面；桌機維持 text-sm
const inputCls =
  'w-full rounded-xl border border-card-border bg-bg px-3 py-2.5 text-base sm:text-sm text-text-base placeholder:text-muted/40 focus:outline-none focus:border-violet-500/60 transition-colors'

/**
 * 後台「官方社群連結」小表單（藝人主頁豐富化 PR 3）。和主表單分開存檔。
 * status = 'missing'：資料庫還沒有 074 的欄位，只顯示「請先貼 074」；
 * status = 'error'：讀取失敗（網路、權限等），只顯示「請重新整理」，不誤導去重貼 074。
 */
export type SocialLinksLoadStatus = 'ok' | 'missing' | 'error'

export default function EditIdolSocialLinksForm({
  idolId,
  status,
  initial,
}: {
  idolId: string
  status: SocialLinksLoadStatus
  initial: SocialLinksFormValues
}) {
  const [values, setValues] = useState<SocialLinksFormValues>(initial)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  if (status !== 'ok') {
    return (
      <div className="rounded-xl bg-card border border-card-border px-4 py-4 flex flex-col gap-2">
        <p className="text-xs font-semibold text-muted uppercase tracking-wide">官方社群連結</p>
        <p className="text-xs text-amber-300/90 leading-snug">
          {status === 'missing'
            ? '資料庫還沒有官方連結欄位。請先在 Supabase SQL Editor 貼上 migration 074，再回來填寫。'
            : '讀取官方連結失敗，請重新整理頁面再試。'}
        </p>
      </div>
    )
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setNotice(null)
    for (const platform of SOCIAL_PLATFORMS) {
      const check = normalizeSocialUrl(platform.key, values[platform.key])
      if ('error' in check) {
        setError(check.error)
        return
      }
    }
    setSubmitting(true)
    try {
      const result = await updateIdolSocialLinks(idolId, values)
      if ('error' in result) setError(result.error)
      else {
        setValues(result.saved)
        setNotice('已儲存官方連結（前台最多 5 分鐘內更新）。')
      }
    } catch {
      setError('儲存失敗，請稍後再試。')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="rounded-xl bg-card border border-card-border px-4 py-4 flex flex-col gap-3">
      <p className="text-xs font-semibold text-muted uppercase tracking-wide">官方社群連結</p>
      <p className="text-[11px] text-muted leading-snug">
        只填官方網站上連過去、或平台官方認證的帳號；不確定就留空。前台只顯示連結，不嵌入、不抓粉絲數。
      </p>
      {SOCIAL_PLATFORMS.map((platform) => (
        <div key={platform.key} className="flex flex-col gap-1.5">
          <label htmlFor={`social-${platform.key}`} className="text-xs font-medium text-muted">
            {platform.label}
          </label>
          <input
            id={`social-${platform.key}`}
            type="url"
            inputMode="url"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            value={values[platform.key]}
            onChange={(e) => setValues((prev) => ({ ...prev, [platform.key]: e.target.value }))}
            placeholder={`例：${platform.example}`}
            className={inputCls}
          />
        </div>
      ))}
      {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
      {notice && <p role="status" className="text-xs text-emerald-400">{notice}</p>}
      <button
        type="submit"
        disabled={submitting}
        className="flex items-center justify-center gap-2 rounded-xl bg-violet-500 px-4 py-3 text-sm font-semibold text-white disabled:opacity-60 transition-opacity"
      >
        {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
        {submitting ? '儲存中…' : '儲存官方連結'}
      </button>
    </form>
  )
}
