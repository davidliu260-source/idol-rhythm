// 執行方式：node scripts/check-admin-require-login.mjs
// 後台守門：未登入／非管理員要送到 /admin/login；正式站不顯示診斷；權限錯誤不帶表名。
// 只讀程式與 git；不連網、不連資料庫、不讀 .env。
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'

const root = new URL('../', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')

const dataModule = (source) => `data:text/javascript,${encodeURIComponent(source)}`

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'react') {
      return {
        url: dataModule('export const cache = (fn) => fn'),
        shortCircuit: true,
      }
    }
    if (specifier === 'next/navigation') {
      return {
        url: dataModule(`
          export const redirect = (url) => {
            globalThis.__admingate.redirects.push(url)
            const err = new Error('NEXT_REDIRECT')
            err.digest = 'NEXT_REDIRECT'
            throw err
          }
        `),
        shortCircuit: true,
      }
    }
    const parent = context.parentURL ?? ''
    if (specifier === './adminAuth' && parent.includes('requireAdminPage')) {
      return {
        url: dataModule('export const getCurrentAdmin = async () => globalThis.__admingate.admin'),
        shortCircuit: true,
      }
    }
    return nextResolve(specifier, context)
  },
})

globalThis.__admingate = {
  admin: { isAdmin: false, user: null, diag: {} },
  redirects: [],
}

const { requireAdminPage } = await import(
  pathToFileURL(new URL('src/lib/supabase/requireAdminPage.ts', root).pathname).href
)
const {
  formatAdminQueryError,
  isAdminPermissionError,
  ADMIN_PERMISSION_DENIED_MESSAGE,
} = await import(pathToFileURL(new URL('src/lib/supabase/adminSafeError.ts', root).pathname).href)

test('權限判斷完全交給 getCurrentAdmin：非管理員轉到 /admin/login，管理員放行', async () => {
  globalThis.__admingate.redirects = []
  globalThis.__admingate.admin = { isAdmin: false, user: null, diag: {} }
  await assert.rejects(
    () => requireAdminPage(),
    (err) => err instanceof Error && err.digest === 'NEXT_REDIRECT',
  )
  assert.deepEqual(globalThis.__admingate.redirects, ['/admin/login'])

  globalThis.__admingate.redirects = []
  globalThis.__admingate.admin = {
    isAdmin: false,
    user: { id: 'u1', email: 'user@example.com' },
    diag: {},
  }
  await assert.rejects(
    () => requireAdminPage(),
    (err) => err instanceof Error && err.digest === 'NEXT_REDIRECT',
    '已登入但不是管理員也要轉走',
  )
  assert.deepEqual(globalThis.__admingate.redirects, ['/admin/login'])

  globalThis.__admingate.redirects = []
  const admin = { isAdmin: true, user: { id: 'admin-1', email: 'dave@example.com' }, diag: {} }
  globalThis.__admingate.admin = admin
  const result = await requireAdminPage()
  assert.equal(result, admin)
  assert.deepEqual(globalThis.__admingate.redirects, [])
})

test('requireAdminPage 只呼叫 getCurrentAdmin 與 redirect，沒有另寫一套權限規則', () => {
  const src = read('src/lib/supabase/requireAdminPage.ts')
  assert.match(src, /import \{ getCurrentAdmin, type AdminAuthResult \} from '\.\/adminAuth'/)
  assert.match(src, /cache\(getCurrentAdmin\)/)
  assert.match(src, /const result = await getCurrentAdminOnce\(\)/)
  assert.match(src, /if \(!result\.isAdmin\)/)
  assert.match(src, /redirect\('\/admin\/login'\)/)
  assert.doesNotMatch(src, /admin_users|from\(|getSupabaseServerClient|getSupabaseServiceClient|SERVICE_ROLE/)
  assert.doesNotMatch(read('src/lib/supabase/adminAuth.ts'), /requireAdminPage|redirect\(/)
})

test('權限錯誤只顯示「沒有權限」，不帶資料表名稱', () => {
  assert.equal(ADMIN_PERMISSION_DENIED_MESSAGE, '沒有權限')
  const cases = [
    { code: '42501', message: 'permission denied for table event_candidates' },
    { code: '42501', message: 'permission denied for table crawler_sources' },
    { code: '', message: 'permission denied for table event_candidates' },
    { code: 'PGRST301', message: 'JWT expired' },
    { code: '42501', message: 'new row violates row-level security policy' },
    { message: 'Row level security is enabled' },
  ]
  for (const error of cases) {
    assert.equal(isAdminPermissionError(error), true, JSON.stringify(error))
    const text = formatAdminQueryError(error, '查詢候選失敗')
    assert.equal(text, '沒有權限')
    assert.doesNotMatch(text, /event_candidates|crawler_sources|table|permission denied|42501/i)
  }
  const helper = read('src/lib/supabase/adminSafeError.ts')
  const logAt = helper.indexOf("console.error('[admin] permission denied'")
  const retAt = helper.indexOf('return ADMIN_PERMISSION_DENIED_MESSAGE')
  assert.ok(logAt > -1 && retAt > logAt, '權限錯誤要先寫進 server log 再回安全文案')

  const other = formatAdminQueryError({ code: 'PGRST204', message: 'column missing' }, '查詢活動失敗')
  assert.equal(other, '查詢活動失敗：[PGRST204] column missing')
  assert.equal(isAdminPermissionError({ code: 'PGRST204', message: 'column missing' }), false)
})

const LIST_PAGES = [
  ['src/app/admin/events/page.tsx', 'getAdminEvents', '查詢活動失敗'],
  ['src/app/admin/idols/page.tsx', 'getAdminIdols', '查詢偶像失敗'],
  ['src/app/admin/event-candidates/page.tsx', 'getCandidates', '查詢候選失敗'],
  ['src/app/admin/sources/page.tsx', 'getSources', '查詢資料來源失敗'],
]

test('列表頁先守門再查資料，權限錯誤走 formatAdminQueryError', () => {
  for (const [path, fetcher, prefix] of LIST_PAGES) {
    const src = read(path)
    assert.match(src, /await requireAdminPage\(\)/, path)
    assert.match(src, new RegExp(`formatAdminQueryError\\(error, '${prefix}'\\)`), path)
    const gate = src.indexOf('await requireAdminPage()')
    const fetchCall = src.indexOf(`await ${fetcher}()`)
    assert.ok(gate > -1 && fetchCall > gate, `${path} 要先守門再呼叫 ${fetcher}`)
    assert.doesNotMatch(src, /Promise\.all\(\[\s*getCurrentAdmin\(\)/, path)
    assert.doesNotMatch(src, /error\.message/, `${path} 不可直接把資料庫錯誤訊息秀出來`)
  }
})

test('後台子路由有共用 layout 守門；登入頁可到達、不會被轉走', () => {
  const layout = read('src/components/admin/AdminRequireLoginLayout.tsx')
  assert.match(layout, /await requireAdminPage\(\)/)
  assert.match(layout, /return children/)

  for (const dir of ['events', 'idols', 'event-candidates', 'sources', 'reports']) {
    const src = read(`src/app/admin/${dir}/layout.tsx`)
    assert.match(src, /AdminRequireLoginLayout/)
    assert.doesNotMatch(src, /login/)
  }

  const loginPage = read('src/app/admin/login/page.tsx')
  assert.doesNotMatch(loginPage, /requireAdminPage|redirect\(/)
  assert.match(loginPage, /LoginForm/)
  assert.equal(existsSync(new URL('src/app/admin/login/layout.tsx', root)), false, '登入頁不可再包一層守門 layout')

  const dashboard = read('src/app/admin/page.tsx')
  const gate = dashboard.indexOf('await requireAdminPage()')
  const stats = dashboard.indexOf('await getAdminStats()')
  assert.ok(gate > -1 && stats > gate, '總覽要先守門再讀統計')
})

test('正式站隱藏 Auth 診斷區塊', () => {
  const src = read('src/app/admin/page.tsx')
  const flag = src.indexOf("process.env.NODE_ENV !== 'production'")
  const diag = src.indexOf('Auth 診斷（開發用）')
  const envOk = src.indexOf('env OK')
  assert.ok(flag > -1, '診斷必須用 NODE_ENV 關掉正式站顯示')
  assert.ok(diag > flag, '「Auth 診斷」要包在非正式站條件裡')
  assert.ok(envOk > flag && envOk > src.indexOf("process.env.NODE_ENV !== 'production'"), '「env OK」也要包在條件裡')
  // 條件區塊在「Admin confirmed banner」之前結束
  const close = src.indexOf('{/* Admin confirmed banner')
  assert.ok(flag < close && diag < close)
})

function isAwaitOnlyGetSupabaseServerClientFile(baseSource, currentSource) {
  if (baseSource === currentSource) return true
  const normalize = (s) => s.replace(/\bawait getSupabaseServerClient\(\)/g, 'getSupabaseServerClient()')
  return normalize(baseSource) === normalize(currentSource)
    && currentSource.includes('await getSupabaseServerClient()')
}

test('既有 getCurrentAdmin 與 middleware 行為沒改；沒有對公開頁加 set-cookie', () => {
  const git = (...args) => execFileSync('git', args, { cwd: new URL('.', root), encoding: 'utf8' })
  const base = git('merge-base', 'origin/main', 'HEAD').trim()
  const adminOk = isAwaitOnlyGetSupabaseServerClientFile(git('show', `${base}:src/lib/supabase/adminAuth.ts`), read('src/lib/supabase/adminAuth.ts'))
  assert.ok(adminOk, '不可改 getCurrentAdmin 的權限邏輯（只允許 await getSupabaseServerClient）')
  const mw = git('diff', base, '--', 'src/middleware.ts').trim()
  assert.equal(mw, '', '不可改 middleware，以免公開頁被多種 cookie 或改到登入流程')

  const middleware = read('src/middleware.ts')
  assert.match(middleware, /Does NOT gate routes \(no redirects\)/)
  assert.doesNotMatch(middleware, /requireAdminPage|redirect\(/)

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
    (p === 'src/lib/supabase/adminAuth.ts' && !isAwaitOnlyGetSupabaseServerClientFile(git('show', `${base}:${p}`), read(p))),
  )
  assert.deepEqual(forbidden, [], `不該動到：${forbidden.join(', ')}`)

  const publicPages = all.filter((p) =>
    /src\/app\/\(.*\)|src\/app\/page\.tsx|src\/app\/schedule|src\/app\/cities|src\/app\/idols\/page/.test(p) &&
    !p.includes('/admin/'),
  )
  // 這支檢查要鎖的是「公開頁不要被多種 cookie」，不是禁止之後的前台修正改公開頁。
  for (const file of publicPages) {
    const src = read(file)
    assert.doesNotMatch(src, /from ['"]next\/headers['"]/, `公開頁不該讀 next/headers：${file}`)
    assert.doesNotMatch(src, /\bset-cookie\b/i, `公開頁不該寫 set-cookie：${file}`)
  }
})
