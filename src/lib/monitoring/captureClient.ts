'use client'

/**
 * 給 error.tsx / global-error.tsx 用：把被錯誤邊界接住的前端錯誤回報給 Sentry。
 * 沒設 NEXT_PUBLIC_SENTRY_DSN 時什麼都不做：Sentry 的 chunk 雖然會在 build 時產生，
 * 但不會被下載、不會初始化。會先等 init 完成再送（見 clientInit.ts）。
 * 送出前的遮蔽由 Sentry.init 的 beforeSend 處理（見 options.ts / scrub.ts）。
 */
export function reportClientError(error: unknown): void {
  if (process.env.NEXT_PUBLIC_SENTRY_DSN) {
    void import('./clientInit')
      .then(({ ensureClientSentry }) => ensureClientSentry())
      .then((Sentry) => {
        Sentry?.captureException(error)
      })
      .catch(() => {
        // 監控本身失敗不能影響頁面
      })
  }
}
