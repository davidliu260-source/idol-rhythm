/**
 * Must #7 錯誤監控（Sentry）——瀏覽器入口。
 *
 * NEXT_PUBLIC_SENTRY_DSN 在 build 時寫入前端；沒設時執行期為 undefined，下面的 if 不成立：
 * Sentry 的 chunk 雖然會在 build 時產生，但不會被下載、不會初始化、不會發任何請求。
 */
if (process.env.NEXT_PUBLIC_SENTRY_DSN) {
  void import('./lib/monitoring/clientInit').then(({ ensureClientSentry }) => ensureClientSentry())
}

export {}
