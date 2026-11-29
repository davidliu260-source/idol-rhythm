// 執行方式：node scripts/check-must7-error-monitoring.mjs
// Must #7 錯誤監控（Sentry）：沒設 DSN 就完全不啟用；有設時不送個資。
// 只讀程式與 git；不連網、不連資料庫、不讀 .env。
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'

const root = new URL('../', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')

registerHooks({
  resolve(specifier, context, nextResolve) {
    const parent = context.parentURL ?? ''
    if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier) && /\.tsx?$/.test(parent)) {
      for (const ext of ['.ts', '.tsx']) {
        try {
          return nextResolve(new URL(specifier + ext, parent).href, context)
        } catch {
          // try next ext
        }
      }
    }
    return nextResolve(specifier, context)
  },
})

const options = await import(new URL('src/lib/monitoring/options.ts', root).href)
const scrub = await import(new URL('src/lib/monitoring/scrub.ts', root).href)

const FAKE_DSN = 'https://publickey@o0.ingest.sentry.io/0'

test('沒設 DSN（或亂填）時伺服器端視為關閉', () => {
  assert.equal(options.getServerDsn({}), undefined)
  assert.equal(options.getServerDsn({ SENTRY_DSN: '' }), undefined)
  assert.equal(options.getServerDsn({ SENTRY_DSN: '   ' }), undefined)
  assert.equal(options.getServerDsn({ SENTRY_DSN: 'not-a-url' }), undefined)
  assert.equal(options.getServerDsn({ SENTRY_DSN: 'http://insecure@x/1' }), undefined)
  assert.equal(options.getServerDsn({ SENTRY_DSN: FAKE_DSN }), FAKE_DSN)
  assert.equal(options.getServerDsn({ NEXT_PUBLIC_SENTRY_DSN: FAKE_DSN }), FAKE_DSN)
  assert.equal(options.normalizeDsn(undefined), undefined)
})

test('instrumentation.ts：沒有 DSN 就先 return，Sentry 只在判斷之後動態載入', () => {
  const src = read('src/instrumentation.ts')
  assert.doesNotMatch(src, /^import\s+(?!type)[^\n]*['"]@sentry\//m, '不可靜態 import @sentry（要動態載入）')
  const reg = src.slice(src.indexOf('export async function register'), src.indexOf('type RequestErrorArgs'))
  const nodeBlock = reg.slice(reg.indexOf("=== 'nodejs'"), reg.indexOf("=== 'edge'"))
  assert.ok(nodeBlock.indexOf('if (!dsn) return') > -1, 'Node 分支沒 DSN 要 return')
  assert.ok(nodeBlock.indexOf('if (!dsn) return') < nodeBlock.indexOf("import('@sentry/nextjs')"), 'return 要在載入 Sentry 之前')
  const edgeBlock = reg.slice(reg.indexOf("=== 'edge'"))
  assert.match(edgeBlock, /^=== 'edge' && process\.env\.SENTRY_BUILD_ENABLED\)/, 'edge 分支要直接用 SENTRY_BUILD_ENABLED 當條件（build 時可刪除）')
  assert.ok(edgeBlock.indexOf('if (!dsn) return') < edgeBlock.indexOf("import('@sentry/nextjs')"))
  const onErr = src.slice(src.indexOf('export async function onRequestError'))
  assert.ok(onErr.indexOf('if (!sentryReady) return') > -1)
  assert.ok(onErr.indexOf('if (!sentryReady) return') < onErr.indexOf("import('@sentry/nextjs')"), 'onRequestError 沒啟用時要先 return')
  assert.match(onErr, /=== 'edge' && process\.env\.SENTRY_BUILD_ENABLED\)/)
})

test('instrumentation-client.ts / captureClient.ts：前端只在有 NEXT_PUBLIC_SENTRY_DSN 時才載入', () => {
  for (const file of ['src/instrumentation-client.ts', 'src/lib/monitoring/captureClient.ts']) {
    const src = read(file)
    assert.doesNotMatch(src, /^import\s+(?!type)[^\n]*['"]@sentry\//m, `${file} 不可靜態 import @sentry`)
    assert.doesNotMatch(src, /^import\s+(?!type)/m, `${file} 不可有靜態 import（全部動態載入）`)
    const gate = src.indexOf('if (process.env.NEXT_PUBLIC_SENTRY_DSN)')
    assert.ok(gate > -1, `${file} 要直接用 process.env.NEXT_PUBLIC_SENTRY_DSN 判斷`)
    assert.ok(gate < src.indexOf("import('"), `${file} 判斷要在任何動態載入之前`)
  }
  const init = read('src/lib/monitoring/clientInit.ts')
  assert.doesNotMatch(init, /^import\s+(?!type)/m, 'clientInit 不可有靜態 import')
  assert.match(init, /if \(!ready\)/, 'init 只做一次')
  assert.match(init, /i\.name !== 'BrowserTracing'/, '前端拿掉 BrowserTracing')
  assert.match(read('src/lib/monitoring/captureClient.ts'), /ensureClientSentry\(\)/, '回報前要等 init 完成')
  for (const file of ['src/instrumentation-client.ts', 'src/lib/monitoring/clientInit.ts', 'src/lib/monitoring/captureClient.ts']) {
    assert.doesNotMatch(read(file), /SENTRY_AUTH_TOKEN|process\.env\.SENTRY_DSN/, `${file}（前端）不可讀非公開變數`)
  }
})

test('錯誤頁會回報，但不直接 import Sentry', () => {
  for (const file of ['src/app/global-error.tsx', 'src/app/error.tsx']) {
    const src = read(file)
    assert.match(src, /reportClientError\(error\)/, `${file} 要回報錯誤`)
    assert.doesNotMatch(src, /@sentry\//, `${file} 不可直接 import @sentry`)
  }
})

test('next.config：沒 DSN 不套 withSentryConfig；沒 token 不上傳 source map、關遙測', () => {
  const src = read('next.config.mjs')
  assert.match(src, /if \(!sentryEnabled\) return config/)
  assert.match(src, /SENTRY_BUILD_ENABLED: sentryEnabled \? '1' : ''/, 'edge 用的 build 時開關')
  assert.doesNotMatch(src, /^import[^\n]*@sentry/m, 'next.config 不可靜態 import @sentry')
  assert.match(src, /telemetry: false/)
  assert.match(src, /silent: true/)
  assert.match(src, /sourcemaps: \{ disable: !canUpload \}/)
  assert.match(src, /errorHandler:/)
  assert.match(src, /tunnelRoute: false/, '不可自動產生公開的 /sentry-tunnel 路由')
  assert.doesNotMatch(src, /automaticVercelMonitors:\s*true/, '不要動 cron')
})

test('共用設定：不開追蹤 / Replay，不收使用者資訊、cookie、標頭、body、query', () => {
  const o = options.buildSentryOptions(FAKE_DSN, undefined)
  assert.equal(o.dsn, FAKE_DSN)
  assert.equal('environment' in o, false, '沒有環境值時交給 SDK 判斷')
  assert.equal('tracesSampleRate' in o, false)
  assert.equal('integrations' in o, false)
  assert.equal('sendDefaultPii' in o, false)
  assert.deepEqual(o.dataCollection, {
    userInfo: false,
    cookies: false,
    httpHeaders: false,
    httpBodies: [],
    urlQueryParams: false,
    stackFrameVariables: false,
    databaseQueryData: false,
    queues: false,
    genAI: { inputs: false, outputs: false },
  })
  assert.equal(typeof o.beforeSend, 'function')
  assert.equal(typeof o.beforeBreadcrumb, 'function')
  assert.equal(options.buildSentryOptions(FAKE_DSN, 'preview').environment, 'preview')
})

test('遮蔽 email、JWT、Bearer、金鑰、URL 敏感參數', () => {
  const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijklmnop'
  const s = scrub.scrubString(
    `user fan@example.com token ${jwt} Bearer abcdef1234567890 sk-ant-abcdefghijklmnop SG.aaaaaaaaaaaaaaaaaaaa.bbbbbbbbbbbbbbbbbbbb /cb?code=xyz&next=/me`,
  )
  assert.doesNotMatch(s, /fan@example\.com/)
  assert.doesNotMatch(s, /eyJhbGci/)
  assert.doesNotMatch(s, /abcdef1234567890/)
  assert.doesNotMatch(s, /sk-ant-abcdefghijklmnop/)
  assert.doesNotMatch(s, /SG\.aaaa/)
  assert.doesNotMatch(s, /code=xyz/)
  assert.match(s, /next=\/me/, '一般參數保留')
  assert.doesNotMatch(scrub.scrubString('/api/ics/me/abcDEF123456?x=1'), /abcDEF123456/, 'ICS 個人 token 要遮蔽')
  assert.match(scrub.scrubString('/api/ics/idols/twice'), /twice/, '公開 ICS 不遮')
  assert.doesNotMatch(scrub.scrubString('mail fan@163.com'), /fan@163\.com/, '數字開頭網域也要遮')
  const cut = scrub.scrubString(`${'a '.repeat(3999)}eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4eHh4eHh4eHgifQ.sigsigsigsigsig`)
  assert.doesNotMatch(cut, /eyJ/, '截斷不可留下半截 JWT')
  for (const keep of ['/events/2026-12-01-sk-olympic-handball-2026', 'logo@2x.png', 'icon@1.5x.webp', '/idols/aespa', '2026-12-08T19:30:00+08:00']) {
    assert.equal(scrub.scrubString(keep), keep, `正常資料不可誤遮：${keep}`)
  }
  const long = 'a'.repeat(300000)
  const t0 = Date.now()
  const out = scrub.scrubString(long)
  assert.ok(Date.now() - t0 < 500, '超長字串要快速處理')
  assert.ok(out.length < 9000, '超長字串要截斷')
})

test('scrubValue：循環參照、類別實例、深度與節點上限', () => {
  const a = { name: 'a' }
  a.self = a
  const out = scrub.scrubValue({ a, err: new Error('x fan@example.com'), when: new Date(0), big: Array.from({ length: 2000 }, (_, i) => ({ i })) })
  assert.equal(out.a.self, '[循環參照]')
  assert.deepEqual(out.err, { name: 'Error', message: `x ${scrub.REDACTED}` })
  assert.equal(out.when, '[Date]')
  assert.ok(JSON.stringify(out).length < 50000, '節點上限')
  let deep = { v: 'secret' }
  for (let i = 0; i < 20; i++) deep = { deep }
  assert.doesNotMatch(JSON.stringify(scrub.scrubValue(deep)), /secret/, '超過深度不可原樣放行')
})

test('scrubEvent：拿掉 cookie、body、使用者 email/IP，遮蔽訊息與麵包屑', () => {
  const ev = scrub.scrubEvent({
    message: 'failed for fan@example.com',
    user: { id: 'u1', email: 'fan@example.com', ip_address: '1.2.3.4' },
    request: {
      url: 'https://idolrhythm.com/auth/callback?code=secret123',
      cookies: { 'sb-access-token': 'x' },
      data: { password: 'p' },
      headers: { Cookie: 'a=b', Authorization: 'Bearer abcdefghijkl', 'User-Agent': 'UA' },
      query_string: 'token=abc&page=2',
    },
    exception: { values: [{ value: 'boom fan@example.com' }] },
    breadcrumbs: [{ message: 'GET ?access_token=zzz', data: { email: 'fan@example.com', url: '/x' } }],
    extra: { nested: { refresh_token: 'r', note: 'mail fan@example.com' } },
  })
  assert.deepEqual(ev.user, { id: 'u1' })
  assert.equal(ev.request.cookies, undefined)
  assert.equal(ev.request.data, undefined)
  assert.doesNotMatch(ev.request.url, /secret123/)
  assert.equal(ev.request.headers.Cookie, scrub.REDACTED)
  assert.equal(ev.request.headers.Authorization, scrub.REDACTED)
  assert.equal(ev.request.headers['User-Agent'], 'UA')
  assert.doesNotMatch(ev.request.query_string, /abc/)
  assert.match(ev.request.query_string, /page=2/)
  assert.doesNotMatch(JSON.stringify(ev), /fan@example\.com|zzz|"r"/)
  const ev2 = scrub.scrubEvent({ exception: { values: [{ value: 'x', stacktrace: { frames: [{ function: 'f', vars: { token: 't' } }] } }] } })
  assert.equal(ev2.exception.values[0].stacktrace.frames[0].vars, undefined, '不送區域變數')
  const ev3 = scrub.scrubEvent({ transaction: 'GET /api/ics/me/abcDEF123456' })
  assert.doesNotMatch(ev3.transaction, /abcDEF123456/, '交易名稱也要遮')
  assert.equal(scrub.scrubValue({ provider_token: 'ya29.xyz' }).provider_token, scrub.REDACTED)
  const strings = scrub.scrubValue(Array.from({ length: 5000 }, () => 'x'))
  assert.ok(strings.filter((v) => v === '[已省略]').length > 4000, '字串也計入節點上限')
  const hostile = new Proxy({}, { getPrototypeOf() { throw new Error('boom') } })
  assert.equal(scrub.scrubValue({ hostile }), '[無法遮蔽]')
  assert.equal(scrub.scrubEvent(null), null)
})

test('package.json 只新增 @sentry/nextjs；vercel.json 沒被動到', () => {
  const pkg = JSON.parse(read('package.json'))
  assert.match(pkg.dependencies['@sentry/nextjs'] ?? '', /^\^11\./, '要有 @sentry/nextjs 11.x')
  const git = (...args) => execFileSync('git', args, { cwd: new URL('.', root), encoding: 'utf8' })
  const base = git('merge-base', 'origin/main', 'HEAD').trim()
  const before = JSON.parse(git('show', `${base}:package.json`))
  const withoutSentry = ({ '@sentry/nextjs': _s, ...rest }) => rest
  // 不論合併前後都成立：除了 @sentry/nextjs，dependencies 不可變（舊 check 放行 package.json 靠這條鎖住）
  assert.deepEqual(withoutSentry(pkg.dependencies), withoutSentry(before.dependencies), '除了 @sentry/nextjs，dependencies 不可變')
  // 其他欄位（devDependencies、scripts、overrides、engines…）一律不可變
  const { dependencies: _d1, ...restNow } = pkg
  const { dependencies: _d2, ...restBefore } = before
  assert.deepEqual(restNow, restBefore, 'package.json 除了 dependencies 加 @sentry/nextjs，其餘欄位不可變')
  const vercel = JSON.parse(read('vercel.json'))
  assert.deepEqual(vercel.regions, ['syd1'])
  assert.deepEqual(Object.keys(vercel).sort(), ['crons', 'regions'])
})
