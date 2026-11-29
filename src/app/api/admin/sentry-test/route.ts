import { NextResponse } from 'next/server'
import { getCurrentAdmin } from '@/lib/supabase/adminAuth'
import { getServerDsn } from '@/lib/monitoring/options'
import {
  DSN_DISABLED_MESSAGE,
  FLUSH_UNCONFIRMED_MESSAGE,
  MONITORING_NOT_READY_MESSAGE,
  TEST_ERROR_MESSAGE_SERVER,
  buildAdminTestErrorMessage,
} from '@/lib/monitoring/adminTestError'
import { allowAdminTestError } from '@/lib/monitoring/adminTestErrorRateLimit'

export const dynamic = 'force-dynamic'

const UNAUTH_MESSAGE = '未授權：需要管理員身份'
const RATE_LIMIT_MESSAGE = '請稍後再試（送出太頻繁）'
const SEND_FAILED_MESSAGE = '送出測試錯誤失敗'

type TestErrorResponse =
  | { ok: true; enabled: false; message: string }
  | { ok: true; enabled: true; eventId: string; flushed: boolean; message?: string }
  | { ok: false; error: string }

function json(body: TestErrorResponse, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  })
}

async function requireAdmin() {
  const { isAdmin, user } = await getCurrentAdmin()
  if (!isAdmin || !user) return null
  return user
}

export async function POST(): Promise<NextResponse<TestErrorResponse>> {
  const user = await requireAdmin()
  // 非管理員一律 403（含未登入），不回 401，避免區分「沒登入」和「已登入但不是管理員」。
  if (!user) return json({ ok: false, error: UNAUTH_MESSAGE }, 403)

  if (!allowAdminTestError(user.id, Date.now())) {
    return json({ ok: false, error: RATE_LIMIT_MESSAGE }, 429)
  }

  const dsn = getServerDsn()
  if (!dsn) return json({ ok: true, enabled: false, message: DSN_DISABLED_MESSAGE })

  try {
    const Sentry = await import('@sentry/nextjs')
    if (!Sentry.getClient()) {
      return json({ ok: true, enabled: false, message: MONITORING_NOT_READY_MESSAGE })
    }
    const error = new Error(buildAdminTestErrorMessage(TEST_ERROR_MESSAGE_SERVER))
    error.name = 'AdminSentryTestError'
    const eventId = Sentry.captureException(error, {
      tags: { 'admin-test-error': 'server' },
    })
    const flushed = await Sentry.flush(2000)
    if (!flushed) {
      return json({
        ok: true,
        enabled: true,
        eventId,
        flushed: false,
        message: FLUSH_UNCONFIRMED_MESSAGE,
      })
    }
    return json({ ok: true, enabled: true, eventId, flushed: true })
  } catch {
    return json({ ok: false, error: SEND_FAILED_MESSAGE }, 500)
  }
}

export async function GET(): Promise<NextResponse<TestErrorResponse>> {
  return json({ ok: false, error: '請用 POST' }, 405)
}
