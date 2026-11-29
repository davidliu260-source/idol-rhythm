// Must #7 錯誤監控（Sentry）：預設關閉。
// 只有 build 時有設 DSN 才套 withSentryConfig；沒設就完全是原本的設定。
// 有設 DSN 但沒設 SENTRY_AUTH_TOKEN 時，不上傳 source map、不建立 release，
// build 不會因此失敗；也關掉 Sentry 的 build 遙測。
const sentryDsn = (process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN || '').trim()
const sentryEnabled = sentryDsn.startsWith('https://')

/** @type {import('next').NextConfig} */
const nextConfig = {
  // build 時寫死的開關（'1' 或 ''）。edge（middleware）不會在 build 時寫入
  // NEXT_PUBLIC_*，所以用這個讓沒啟用時 Sentry 整段從 middleware 移除。
  env: { SENTRY_BUILD_ENABLED: sentryEnabled ? '1' : '' },
  // Twitter image routes share their renderer with OG routes. Include the
  // local font explicitly so each deployed image function can read it.
  outputFileTracingIncludes: {
    '/**/{opengraph,twitter}-image': ['./assets/fonts/NotoSansTC-Bold-subset.otf'],
  },
  async redirects() {
    return [
      { source: '/favorites', destination: '/atlas', permanent: false },
      { source: '/calendar', destination: '/schedule', permanent: true },
    ]
  },
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: 'picsum.photos' },
      { protocol: 'https', hostname: 'api.dicebear.com' },
    ],
  },
}

async function withOptionalSentry(config) {
  if (!sentryEnabled) return config
  const { withSentryConfig } = await import('@sentry/nextjs/config')
  const canUpload = Boolean(
    process.env.SENTRY_AUTH_TOKEN && process.env.SENTRY_ORG && process.env.SENTRY_PROJECT,
  )
  return withSentryConfig(config, {
    org: process.env.SENTRY_ORG,
    project: process.env.SENTRY_PROJECT,
    authToken: canUpload ? process.env.SENTRY_AUTH_TOKEN : undefined,
    silent: true,
    telemetry: false,
    // 不要自動產生公開的 /sentry-tunnel 路由與全站 rewrite（Vercel build 時預設會加）
    tunnelRoute: false,
    // 沒開效能追蹤，不需要 router transition hook
    suppressOnRouterTransitionStartWarning: true,
    sourcemaps: { disable: !canUpload },
    release: canUpload ? undefined : { create: false, finalize: false },
    errorHandler: (err) => {
      // source map 上傳等 build 期步驟失敗時只警告，不讓部署失敗
      console.warn('[sentry] build step skipped:', err?.message ?? err)
    },
  })
}

export default await withOptionalSentry(nextConfig)
