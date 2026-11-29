'use client'

import { useState } from 'react'
import { Bug, Loader2 } from 'lucide-react'
import {
  DSN_DISABLED_MESSAGE,
  FLUSH_UNCONFIRMED_MESSAGE,
  MONITORING_NOT_READY_MESSAGE,
  SENT_MESSAGE,
  TEST_ERROR_MESSAGE_CLIENT,
  buildAdminTestErrorMessage,
} from '@/lib/monitoring/adminTestError'

type SideResult =
  | { status: 'idle' }
  | { status: 'pending' }
  | { status: 'disabled'; message?: string }
  | { status: 'sent'; eventId?: string; confirmed: boolean }
  | { status: 'error'; message: string }

function formatResult(label: string, result: SideResult): string | null {
  if (result.status === 'pending') return `${label}：送出中…`
  if (result.status === 'disabled') return `${label}：${result.message ?? DSN_DISABLED_MESSAGE}`
  if (result.status === 'sent') {
    const body = result.confirmed ? SENT_MESSAGE : FLUSH_UNCONFIRMED_MESSAGE
    return result.eventId ? `${label}：${body}（編號 ${result.eventId}）` : `${label}：${body}`
  }
  if (result.status === 'error') return `${label}：${result.message}`
  return null
}

/**
 * 管理員專用：各送一筆前端與伺服器測試錯誤，用來確認 Sentry 有沒有收到。
 * 用 captureException，不會丟出未處理錯誤，也不會讓頁面壞掉。
 */
export default function SentryTestErrorButton() {
  const [client, setClient] = useState<SideResult>({ status: 'idle' })
  const [server, setServer] = useState<SideResult>({ status: 'idle' })
  const pending = client.status === 'pending' || server.status === 'pending'

  async function sendClient() {
    if (!process.env.NEXT_PUBLIC_SENTRY_DSN) {
      setClient({ status: 'disabled' })
      return
    }
    try {
      const { ensureClientSentry } = await import('@/lib/monitoring/clientInit')
      const Sentry = await ensureClientSentry()
      if (!Sentry?.getClient()) {
        setClient({ status: 'disabled', message: MONITORING_NOT_READY_MESSAGE })
        return
      }
      const error = new Error(buildAdminTestErrorMessage(TEST_ERROR_MESSAGE_CLIENT))
      error.name = 'AdminSentryTestError'
      const eventId = Sentry.captureException(error, {
        tags: { 'admin-test-error': 'client' },
      })
      const flushed = await Sentry.flush(2000)
      setClient({ status: 'sent', eventId, confirmed: flushed })
    } catch {
      setClient({ status: 'error', message: '前端測試錯誤送出失敗' })
    }
  }

  async function sendServer() {
    try {
      const response = await fetch('/api/admin/sentry-test', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
      })
      const body = (await response.json().catch(() => null)) as {
        ok?: boolean
        enabled?: boolean
        eventId?: string
        flushed?: boolean
        message?: string
        error?: string
      } | null
      if (response.status === 429) {
        setServer({ status: 'error', message: body?.error ?? '請稍後再試（送出太頻繁）' })
        return
      }
      if (!response.ok || !body?.ok) {
        setServer({ status: 'error', message: body?.error ?? `送出失敗（HTTP ${response.status}）` })
        return
      }
      if (!body.enabled) {
        setServer({ status: 'disabled', message: body.message })
        return
      }
      setServer({
        status: 'sent',
        eventId: body.eventId,
        confirmed: body.flushed !== false,
      })
    } catch {
      setServer({ status: 'error', message: '伺服器測試錯誤送出失敗' })
    }
  }

  async function run() {
    setClient({ status: 'pending' })
    setServer({ status: 'pending' })
    await Promise.all([sendClient(), sendServer()])
  }

  const clientText = formatResult('前端', client)
  const serverText = formatResult('伺服器', server)

  return (
    <div className="rounded-xl bg-card border border-card-border px-3 py-3 flex flex-col gap-2">
      <p className="text-xs font-semibold text-text-base">錯誤監控測試</p>
      <p className="text-xs text-muted leading-snug">
        按下後會各送一筆前端和伺服器的測試錯誤，用來確認監控有沒有收到。不會讓這個頁面壞掉，也不會改任何資料。
      </p>
      <button
        type="button"
        onClick={() => { void run() }}
        disabled={pending}
        className="self-start inline-flex items-center gap-1.5 rounded-lg border border-card-border bg-card px-3 py-1.5 text-xs font-semibold text-text-base disabled:opacity-50"
      >
        {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Bug className="h-3.5 w-3.5" />}
        送測試錯誤
      </button>
      {clientText && <p className="text-[11px] text-muted break-all">{clientText}</p>}
      {serverText && <p className="text-[11px] text-muted break-all">{serverText}</p>}
    </div>
  )
}
