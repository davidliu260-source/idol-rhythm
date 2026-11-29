/**
 * Must #7 錯誤監控（Sentry）——伺服器與 edge 入口。
 *
 * 預設關閉：
 * - Node.js（頁面、API、cron）：沒設 SENTRY_DSN / NEXT_PUBLIC_SENTRY_DSN 就直接結束，
 *   @sentry/nextjs 不會被載入。
 * - Edge（middleware）：另外看 next.config 在 build 時寫死的 SENTRY_BUILD_ENABLED。
 *   build 時沒設 DSN，整段在 build 時就被移除，middleware 不會多帶 Sentry 的程式。
 *
 * 注意：process.env.NEXT_RUNTIME 與 process.env.SENTRY_BUILD_ENABLED 都要「直接寫在 if 裡」，
 * Next 才會在 build 時把它們換成常數並刪掉用不到的分支。
 */
import { buildSentryOptions, getServerDsn } from './lib/monitoring/options'

let sentryReady = false

export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const dsn = getServerDsn()
    if (!dsn) return
    const Sentry = await import('@sentry/nextjs')
    Sentry.init(buildSentryOptions(dsn, process.env.VERCEL_ENV))
    sentryReady = true
    return
  }

  if (process.env.NEXT_RUNTIME === 'edge' && process.env.SENTRY_BUILD_ENABLED) {
    const dsn = getServerDsn()
    if (!dsn) return
    const Sentry = await import('@sentry/nextjs')
    Sentry.init(buildSentryOptions(dsn, process.env.VERCEL_ENV))
    sentryReady = true
  }
}

type RequestErrorArgs = Parameters<typeof import('@sentry/nextjs').captureRequestError>

// 伺服器元件、Route Handler、middleware 拋出的錯誤；沒啟用時直接結束
export async function onRequestError(...args: RequestErrorArgs) {
  if (!sentryReady) return

  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const Sentry = await import('@sentry/nextjs')
    Sentry.captureRequestError(...args)
    return
  }

  if (process.env.NEXT_RUNTIME === 'edge' && process.env.SENTRY_BUILD_ENABLED) {
    const Sentry = await import('@sentry/nextjs')
    Sentry.captureRequestError(...args)
  }
}
