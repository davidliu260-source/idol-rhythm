// 執行方式：node scripts/check-admin-sentry-test-error.mjs
// 後台「送測試錯誤」按鈕：只有管理員能用；沒設 DSN 就提示未啟用；不丟未處理錯誤。
// 只讀程式與 git；不連網、不連資料庫、不讀 .env。
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = new URL('../', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')

const dataModule = (source) => `data:text/javascript,${encodeURIComponent(source)}`
const MOCKS = {
  'next/server': `export const NextResponse = { json: (body, init) => ({ body, status: init?.status ?? 200, headers: init?.headers ?? {} }) }`,
  '@/lib/supabase/adminAuth': 'export const getCurrentAdmin = async () => globalThis.__testerror.admin',
  '@/lib/monitoring/options': 'export const getServerDsn = () => globalThis.__testerror.dsn',
  '@sentry/nextjs': `export const getClient = () => globalThis.__testerror.client
  export const captureException = (...args) => {
    globalThis.__testerror.captures.push(args)
    return globalThis.__testerror.eventId
  }
  export const flush = async () => {
    globalThis.__testerror.flushed += 1
    return globalThis.__testerror.flushOk
  }`,
}

function withExtension(url) {
  for (const ext of ['.ts', '.tsx']) if (existsSync(fileURLToPath(url + ext))) return url + ext
  return url
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (MOCKS[specifier]) return { url: dataModule(MOCKS[specifier]), shortCircuit: true }
    if (specifier.startsWith('@/')) {
      return nextResolve(withExtension(new URL(`src/${specifier.slice(2)}`, root).href), context)
    }
    const parent = context.parentURL ?? ''
    if (specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier) && /\.tsx?$/.test(parent)) {
      return nextResolve(withExtension(new URL(specifier, parent).href), context)
    }
    return nextResolve(specifier, context)
  },
})

globalThis.__testerror = {
  admin: { isAdmin: false, user: null },
  dsn: undefined,
  client: {},
  eventId: 'evt-test-1',
  captures: [],
  flushed: 0,
  flushOk: true,
}

const {
  DSN_DISABLED_MESSAGE,
  TEST_ERROR_MESSAGE_CLIENT,
  TEST_ERROR_MESSAGE_SERVER,
  MONITORING_NOT_READY_MESSAGE,
  FLUSH_UNCONFIRMED_MESSAGE,
  SENT_MESSAGE,
  buildAdminTestErrorMessage,
} = await import(new URL('src/lib/monitoring/adminTestError.ts', root).href)

const {
  allowAdminTestError,
  resetAdminTestErrorRateLimit,
  ADMIN_TEST_ERROR_MAX_PER_WINDOW,
} = await import(new URL('src/lib/monitoring/adminTestErrorRateLimit.ts', root).href)

const route = await import(pathToFileURL(fileURLToPath(new URL('src/app/api/admin/sentry-test/route.ts', root))).href)

function header(res, name) {
  const headers = res.headers
  if (!headers) return undefined
  if (typeof headers.get === 'function') return headers.get(name)
  return headers[name] ?? headers[name.toLowerCase()]
}

function resetCapture() {
  globalThis.__testerror.captures = []
  globalThis.__testerror.flushed = 0
  globalThis.__testerror.eventId = 'evt-test-1'
  globalThis.__testerror.client = {}
  globalThis.__testerror.flushOk = true
}

test('頻率限制：同一人一分鐘內第 6 次拒絕，另一人不受影響', () => {
  resetAdminTestErrorRateLimit()
  const t0 = 1_000_000
  for (let i = 0; i < ADMIN_TEST_ERROR_MAX_PER_WINDOW; i++) {
    assert.equal(allowAdminTestError('admin-a', t0 + i), true)
  }
  assert.equal(allowAdminTestError('admin-a', t0 + 10), false)
  assert.equal(allowAdminTestError('admin-b', t0 + 10), true)
  assert.equal(allowAdminTestError('admin-a', t0 + 60_000), true, '視窗過後應放行')
})

test('測試文案前綴固定，每次組出來的 message 都不同', () => {
  const a = buildAdminTestErrorMessage(TEST_ERROR_MESSAGE_SERVER, 111)
  const b = buildAdminTestErrorMessage(TEST_ERROR_MESSAGE_SERVER, 222)
  assert.ok(a.startsWith(TEST_ERROR_MESSAGE_SERVER))
  assert.ok(b.startsWith(TEST_ERROR_MESSAGE_SERVER))
  assert.notEqual(a, b)
  assert.equal(a, `${TEST_ERROR_MESSAGE_SERVER} 111`)
})

test('非管理員 POST 回 403，不載入 Sentry、不送錯誤', async () => {
  resetAdminTestErrorRateLimit()
  resetCapture()
  globalThis.__testerror.admin = { isAdmin: false, user: null }
  globalThis.__testerror.dsn = 'https://publickey@o0.ingest.sentry.io/0'
  const denied = await route.POST()
  assert.equal(denied.status, 403)
  assert.deepEqual(denied.body, { ok: false, error: '未授權：需要管理員身份' })
  assert.equal(header(denied, 'Cache-Control'), 'no-store')
  assert.deepEqual(globalThis.__testerror.captures, [])
  assert.equal(globalThis.__testerror.flushed, 0)

  globalThis.__testerror.admin = { isAdmin: false, user: { id: 'u-not-admin' } }
  const deniedLoggedIn = await route.POST()
  assert.equal(deniedLoggedIn.status, 403)
  assert.deepEqual(globalThis.__testerror.captures, [])
})

test('管理員且沒設 DSN：回未啟用文案，不載入 Sentry', async () => {
  resetAdminTestErrorRateLimit()
  resetCapture()
  globalThis.__testerror.admin = { isAdmin: true, user: { id: 'admin-1' } }
  globalThis.__testerror.dsn = undefined
  const res = await route.POST()
  assert.equal(res.status, 200)
  assert.deepEqual(res.body, { ok: true, enabled: false, message: DSN_DISABLED_MESSAGE })
  assert.equal(header(res, 'Cache-Control'), 'no-store')
  assert.deepEqual(globalThis.__testerror.captures, [])
  assert.equal(globalThis.__testerror.flushed, 0)
})

test('管理員有 DSN 但 getClient 為空：回尚未初始化，不送錯誤', async () => {
  resetAdminTestErrorRateLimit()
  resetCapture()
  globalThis.__testerror.admin = { isAdmin: true, user: { id: 'admin-1' } }
  globalThis.__testerror.dsn = 'https://publickey@o0.ingest.sentry.io/0'
  globalThis.__testerror.client = null
  const res = await route.POST()
  assert.equal(res.status, 200)
  assert.deepEqual(res.body, { ok: true, enabled: false, message: MONITORING_NOT_READY_MESSAGE })
  assert.deepEqual(globalThis.__testerror.captures, [])
  assert.equal(globalThis.__testerror.flushed, 0)
})

test('管理員且有 DSN：captureException 後回事件編號，並 flush', async () => {
  resetAdminTestErrorRateLimit()
  resetCapture()
  globalThis.__testerror.admin = { isAdmin: true, user: { id: 'admin-1' } }
  globalThis.__testerror.dsn = 'https://publickey@o0.ingest.sentry.io/0'
  const res = await route.POST()
  assert.equal(res.status, 200)
  assert.deepEqual(res.body, { ok: true, enabled: true, eventId: 'evt-test-1', flushed: true })
  assert.equal(header(res, 'Cache-Control'), 'no-store')
  assert.equal(globalThis.__testerror.captures.length, 1)
  const [error, context] = globalThis.__testerror.captures[0]
  assert.equal(error instanceof Error, true)
  assert.equal(error.message.startsWith(TEST_ERROR_MESSAGE_SERVER), true, error.message)
  assert.match(error.message, / \d+$/)
  assert.equal(error.name, 'AdminSentryTestError')
  assert.equal(context.tags['admin-test-error'], 'server')
  assert.equal(globalThis.__testerror.flushed, 1)
})

test('flush 回 false 時標記未確認送出，仍帶事件編號', async () => {
  resetAdminTestErrorRateLimit()
  resetCapture()
  globalThis.__testerror.admin = { isAdmin: true, user: { id: 'admin-1' } }
  globalThis.__testerror.dsn = 'https://publickey@o0.ingest.sentry.io/0'
  globalThis.__testerror.flushOk = false
  const res = await route.POST()
  assert.equal(res.status, 200)
  assert.deepEqual(res.body, {
    ok: true,
    enabled: true,
    eventId: 'evt-test-1',
    flushed: false,
    message: FLUSH_UNCONFIRMED_MESSAGE,
  })
  assert.equal(globalThis.__testerror.captures.length, 1)
})

test('管理員連續送超過上限回 429；GET 回 405', async () => {
  resetAdminTestErrorRateLimit()
  resetCapture()
  globalThis.__testerror.admin = { isAdmin: true, user: { id: 'admin-1' } }
  globalThis.__testerror.dsn = undefined
  for (let i = 0; i < ADMIN_TEST_ERROR_MAX_PER_WINDOW; i++) {
    assert.equal((await route.POST()).status, 200)
  }
  const limited = await route.POST()
  assert.equal(limited.status, 429)
  assert.deepEqual(limited.body, { ok: false, error: '請稍後再試（送出太頻繁）' })
  assert.equal(header(limited, 'Cache-Control'), 'no-store')

  const get = await route.GET()
  assert.equal(get.status, 405)
  assert.deepEqual(get.body, { ok: false, error: '請用 POST' })
  assert.equal(header(get, 'Cache-Control'), 'no-store')
})

test('路由：force-dynamic、管理員檢查在前、動態載入 Sentry、不寫資料庫、不丟未處理錯誤', () => {
  const src = read('src/app/api/admin/sentry-test/route.ts')
  assert.match(src, /export const dynamic = 'force-dynamic'/)
  assert.match(src, /Cache-Control': 'no-store'/)
  assert.match(src, /getCurrentAdmin\(\)/)
  assert.match(src, /status,\s*403|,\s*403\)/)
  const adminCheck = src.indexOf('getCurrentAdmin')
  const sentryImport = src.indexOf("import('@sentry/nextjs')")
  assert.ok(adminCheck > -1 && sentryImport > adminCheck, '管理員檢查要在載入 Sentry 之前')
  assert.ok(src.indexOf('getServerDsn()') < sentryImport, '沒 DSN 時不可載入 Sentry')
  assert.match(src, /Sentry\.getClient\(\)/)
  assert.doesNotMatch(src, /^import\s+(?!type)[^\n]*['"]@sentry\//m, '不可靜態 import @sentry')
  assert.doesNotMatch(src, /getSupabaseServerClient|from\(|\.insert\(|\.update\(|\.delete\(|\.upsert\(/)
  assert.match(src, /Sentry\.captureException/)
  assert.match(src, /Sentry\.flush/)
  assert.match(src, /try \{/)
  assert.match(src, /buildAdminTestErrorMessage\(TEST_ERROR_MESSAGE_SERVER\)/)
  assert.doesNotMatch(src, /throw new Error/, '不可另外丟出會弄壞請求的錯誤')
  assert.doesNotMatch(src, /if \(!eventId\)/, 'eventId 永遠有值，不可當成送出成功的依據')
})

test('後台首頁只有管理員看得到按鈕；按鈕不丟未處理錯誤，且前端先看 DSN 再載入', () => {
  const page = read('src/app/admin/page.tsx')
  assert.match(page, /import SentryTestErrorButton from '@\/components\/admin\/SentryTestErrorButton'/)
  assert.match(page, /\{isAdmin && \(\s*<div className="px-4 mb-4">\s*<SentryTestErrorButton \/>\s*<\/div>\s*\)\}/s)

  const button = read('src/components/admin/SentryTestErrorButton.tsx')
  assert.match(button, /^'use client'/m)
  assert.match(button, /送測試錯誤/)
  const gate = button.indexOf('if (!process.env.NEXT_PUBLIC_SENTRY_DSN)')
  const dyn = button.indexOf("import('@/lib/monitoring/clientInit')")
  assert.ok(gate > -1, '前端要直接用 NEXT_PUBLIC_SENTRY_DSN 判斷')
  assert.ok(dyn > gate, '判斷要在動態載入之前')
  assert.doesNotMatch(button, /^import\s+(?!type)[^\n]*['"]@sentry\//m, '按鈕不可靜態 import @sentry')
  assert.match(button, /Sentry\.captureException/)
  assert.match(button, /Sentry\?\.getClient\(\)/)
  assert.match(button, /buildAdminTestErrorMessage\(TEST_ERROR_MESSAGE_CLIENT\)/)
  assert.match(button, /DSN_DISABLED_MESSAGE/)
  assert.match(button, /SENT_MESSAGE/)
  assert.match(button, /FLUSH_UNCONFIRMED_MESSAGE/)
  assert.match(button, /fetch\('\/api\/admin\/sentry-test'/)
  assert.match(button, /method: 'POST'/)
  assert.match(button, /formatResult\('前端'/)
  assert.match(button, /formatResult\('伺服器'/)
  assert.match(button, /編號 \$\{result\.eventId\}/)
  assert.doesNotMatch(button, /throw new Error/, '按鈕不可丟出會弄壞頁面的錯誤')
  assert.doesNotMatch(button, /adminTestErrorRateLimit/, '頻率限制不可打進前端')
})

test('測試文案清楚；sitemap 不含後台或此路由；沒動 crons／migration／vercel.json／依賴', () => {
  assert.equal(TEST_ERROR_MESSAGE_CLIENT, '星動時刻 測試錯誤（管理員手動送出・前端）')
  assert.equal(TEST_ERROR_MESSAGE_SERVER, '星動時刻 測試錯誤（管理員手動送出・伺服器）')
  assert.equal(DSN_DISABLED_MESSAGE, '錯誤監控未啟用（沒設 DSN）')
  assert.equal(MONITORING_NOT_READY_MESSAGE, '有設 DSN，但錯誤監控尚未初始化')
  assert.equal(FLUSH_UNCONFIRMED_MESSAGE, '已排入、但 2 秒內未確認送出')
  assert.equal(SENT_MESSAGE, '已交給 Sentry，請用編號到 Sentry 查')

  const sitemap = read('src/lib/seo/sitemap.ts')
  assert.doesNotMatch(sitemap, /\/admin|sentry-test|\/api\//)

  const git = (...args) => execFileSync('git', args, { cwd: new URL('.', root), encoding: 'utf8' })
  const base = git('merge-base', 'origin/main', 'HEAD').trim()
  // 藝人主頁豐富化 PR 5（成員資料）只放行 migration 076（改在這一行，和 PR 4 改的 all 那行隔開，合併順序互不衝突）
  const changed = git('diff', '--name-only', base).trim().split('\n').filter(Boolean).filter((p) => p !== 'supabase/migrations/076_idol_members.sql')
  const untracked = git('ls-files', '--others', '--exclude-standard').trim().split('\n').filter(Boolean)
  // 收藏活動與提醒寫入權限收緊（不能自填建立時間，提醒不能自填已寄出）只放行 migration 080（內容由 check-saved-events-reminders-insert-columns.mjs 鎖住；另寫一段、不改 077／075／076 的放行行）
  for (const list of [changed, untracked]) list.splice(0, list.length, ...list.filter((p) => p !== 'supabase/migrations/080_saved_events_reminders_insert_columns.sql'))
  // 追蹤寫入權限收緊（user_follows 只能寫兩欄）只放行 migration 077（內容由 check-user-follows-insert-columns.mjs 鎖住；另寫一段、不改 075／076 的放行行）
  for (const list of [changed, untracked]) list.splice(0, list.length, ...list.filter((p) => p !== 'supabase/migrations/077_user_follows_insert_columns.sql'))
  // 熱度防刷（取消再追蹤不算近 30 天新增）只放行 migration 079（內容由 check-fan-stats-refollow-dedupe.mjs 鎖住；另寫一段、不改 075／076／077／078 的放行行）
  for (const list of [changed, untracked]) list.splice(0, list.length, ...list.filter((p) => p !== 'supabase/migrations/079_fan_stats_refollow_dedupe.sql'))
  // 藝人主頁豐富化 PR 4（站內追蹤人數與熱度）只放行 migration 075（寫在這裡、不動下面的禁止清單，和 PR 3 的放行互不衝突）
  const all = [...changed, ...untracked].filter((p) => p !== 'supabase/migrations/075_idol_fan_stats.sql')
  const forbidden = all.filter((p) =>
    p === 'vercel.json' ||
    p === 'package.json' ||
    p === 'package-lock.json' ||
    // 藝人主頁豐富化 PR 3（官方社群連結）只放行 migration 074
    (p.startsWith('supabase/migrations/') && p !== 'supabase/migrations/074_idol_social_links.sql' && p !== 'supabase/migrations/078_idol_media_embeds.sql') || // 078：藝人主頁豐富化 PR 6（官方動態），內容由 check-idol-official-embeds.mjs 鎖住
    p === 'src/middleware.ts' ||
    p.startsWith('src/app/api/cron/') ||
    /(^|\/)\.env/.test(p)
  )
  assert.deepEqual(forbidden, [], `不可改這些檔：${forbidden.join(', ')}`)
})
