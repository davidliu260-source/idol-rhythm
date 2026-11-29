/**
 * Must #7 錯誤監控：開關與共用設定。
 *
 * 預設關閉：沒有設定 DSN 環境變數時，三個入口（伺服器、edge、瀏覽器）都不會
 * 載入 Sentry、不會初始化、也不會發出任何網路請求。
 *
 * - 伺服器 / edge：SENTRY_DSN（沒設時退回 NEXT_PUBLIC_SENTRY_DSN）
 * - 瀏覽器：NEXT_PUBLIC_SENTRY_DSN（build 時寫進前端，改了要重新部署）
 *
 * 這個檔案不 import Sentry，純函式，方便 check script 測試。
 */
import { scrubBreadcrumb, scrubEvent } from './scrub'

export function normalizeDsn(value: string | undefined | null): string | undefined {
  const v = (value ?? '').trim()
  return v.startsWith('https://') ? v : undefined
}

/** 伺服器與 edge 用的 DSN；undefined 代表關閉。 */
export function getServerDsn(env: Record<string, string | undefined> = process.env): string | undefined {
  return normalizeDsn(env.SENTRY_DSN) ?? normalizeDsn(env.NEXT_PUBLIC_SENTRY_DSN)
}

/**
 * 共用的 init 設定。刻意保守：
 * - 不開效能追蹤（不設 tracesSampleRate）、不開 Session Replay
 * - 不收使用者資訊、cookie、HTTP 標頭與 body、URL query
 * - beforeSend / beforeBreadcrumb 再做一次遮蔽
 */
export function buildSentryOptions(dsn: string, environment: string | undefined) {
  return {
    dsn,
    // 沒值時不放這個 key，讓 SDK 自己判斷（VERCEL_ENV／NODE_ENV），避免 preview 被標成 production
    ...(environment ? { environment } : {}),
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      // 空陣列＝不收任何 request/response body
      httpBodies: [] as never[],
      urlQueryParams: false,
      stackFrameVariables: false,
      databaseQueryData: false,
      queues: false,
      genAI: { inputs: false, outputs: false },
    },
    beforeSend: scrubEvent,
    beforeBreadcrumb: scrubBreadcrumb,
  }
}
