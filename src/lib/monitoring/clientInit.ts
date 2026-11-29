/**
 * 瀏覽器端 Sentry 初始化（只做一次）。
 * instrumentation-client.ts 頁面一載入就呼叫；captureClient.ts 回報前也會等它，
 * 避免「init 還沒完成就送錯誤」被靜默丟掉。
 *
 * 只能在 `if (process.env.NEXT_PUBLIC_SENTRY_DSN)` 判斷之後呼叫。
 */
type SentryModule = typeof import('@sentry/nextjs')

let ready: Promise<SentryModule | null> | null = null

export function ensureClientSentry(): Promise<SentryModule | null> {
  if (!ready) {
    ready = Promise.all([import('@sentry/nextjs'), import('./options')])
      .then(([Sentry, { buildSentryOptions, normalizeDsn }]) => {
        const dsn = normalizeDsn(process.env.NEXT_PUBLIC_SENTRY_DSN)
        if (!dsn) return null
        Sentry.init({
          ...buildSentryOptions(dsn, process.env.NEXT_PUBLIC_VERCEL_ENV),
          // 沒開效能追蹤：拿掉預設的 BrowserTracing（不 patch history / fetch）
          integrations: (defaults) => defaults.filter((i) => i.name !== 'BrowserTracing'),
        })
        return Sentry
      })
      .catch(() => {
        // 監控本身載入失敗不能影響頁面；下次回報時再試一次
        ready = null
        return null
      })
  }
  return ready
}
