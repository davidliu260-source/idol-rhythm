import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import test from 'node:test'

registerHooks({ resolve(specifier, context, nextResolve) {
  return nextResolve(specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier) ? `${specifier}.ts` : specifier, context)
} })

const { safeNextPath, isAdminPath } = await import('../src/lib/safeNextPath.ts')
const {
  classifyAuthLinkError, toEmailOtpType, isPlausibleTokenHash, defaultNextForOtpType, authErrorPath, toAuthLinkErrorReason,
} = await import('../src/lib/authLinkErrors.ts')
const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

test('next 只接受本站相對路徑（擋掉各種導去外站的寫法）', () => {
  for (const ok of ['/admin', '/me', '/reset-password', '/events/abc?x=1', '/idols/%E5%8F%B0']) {
    assert.equal(safeNextPath(ok), ok)
  }
  const bad = [
    null, undefined, '', 'https://evil.com', 'http://evil.com/admin', 'javascript:alert(1)', 'evil.com',
    '//evil.com', '///evil.com', '/\\evil.com', '/\\\\evil.com', '\\\\evil.com', '/admin\\..\\x',
    '/.//evil.com', '/a/..//evil.com', '/..//evil.com', '/admin/..//evil.com', '/admin//x',
    '/\t/evil.com', '/\n/evil.com', '/ /evil.com', '/\u0000', `/${'a'.repeat(600)}`,
  ]
  for (const b of bad) assert.equal(safeNextPath(b), '/me', `應擋下 ${JSON.stringify(b)}`)
  assert.equal(safeNextPath('//evil.com', '/admin'), '/admin')
  // 正規化後仍是本站路徑
  assert.equal(safeNextPath('/a/../admin'), '/admin')
})

test('後台路徑判斷', () => {
  assert.ok(isAdminPath('/admin'))
  assert.ok(isAdminPath('/admin/events'))
  assert.ok(!isAdminPath('/administrator'))
  assert.ok(!isAdminPath('/me'))
})

test('Supabase 連結錯誤分類', () => {
  assert.equal(classifyAuthLinkError('otp_expired', 'Email link is invalid or has expired'), 'expired')
  assert.equal(classifyAuthLinkError(null, 'Email link is invalid or has expired', 'access_denied'), 'expired')
  assert.equal(classifyAuthLinkError(null, 'Token has expired or is invalid'), 'expired')
  assert.equal(classifyAuthLinkError(null, 'invalid request: both auth code and code verifier should be non-empty'), 'other_browser')
  assert.equal(classifyAuthLinkError('flow_state_not_found', 'invalid flow state, no valid flow state found'), 'other_browser')
  assert.equal(classifyAuthLinkError(null, null, null), 'missing')
  assert.equal(classifyAuthLinkError('access_denied', 'User cancelled'), 'unknown')
  assert.equal(classifyAuthLinkError('flow_state_expired', 'flow state has expired'), 'other_browser')
  assert.equal(classifyAuthLinkError('PKCE code verifier not found in storage.'), 'other_browser')
  assert.equal(toAuthLinkErrorReason('bogus'), 'unknown')
  assert.equal(authErrorPath('expired', '/reset-password'), '/auth/error?reason=expired&next=%2Freset-password')
})

test('token_hash 與 type 檢查', () => {
  assert.equal(toEmailOtpType('recovery'), 'recovery')
  assert.equal(toEmailOtpType('sms'), null)
  assert.equal(toEmailOtpType(null), null)
  assert.ok(isPlausibleTokenHash('pkce_0123456789abcdef0123456789abcdef0123456789abcdef01234567'))
  assert.ok(isPlausibleTokenHash('0123456789abcdef0123456789abcdef0123456789abcdef01234567'))
  assert.ok(!isPlausibleTokenHash('abc'))
  assert.ok(!isPlausibleTokenHash('<script>alert(1)</script>'))
  assert.equal(defaultNextForOtpType('recovery'), '/reset-password')
  assert.equal(defaultNextForOtpType('email'), '/me')
})

test('後台登入頁有 Google 登入，回到 /admin，走同一個 callback 與瀏覽器 client', () => {
  const form = read('src/app/admin/login/LoginForm.tsx')
  assert.match(form, /signInWithOAuth\(\{\s*provider: 'google'/)
  assert.match(form, /\/auth\/callback\?next=\$\{encodeURIComponent\('\/admin'\)\}/)
  assert.match(form, /使用 Google 登入/)
  assert.match(form, /getBrowserSupabaseClient/)
  assert.match(read('src/app/login/LoginForm.tsx'), /getBrowserSupabaseClient/)
  // 管理員判斷不變：/admin 仍用 getCurrentAdmin（伺服器端讀同一組 cookie）
  assert.match(read('src/app/admin/page.tsx'), /getCurrentAdmin\(\)|requireAdminPage\(\)/)
  assert.match(read('src/lib/supabase/adminAuth.ts'), /getSupabaseServerClient\(\)/)
  assert.match(read('src/lib/supabase/adminAuth.ts'), /from\('admin_users'\)[\s\S]+is_active', true/)
})

test('後台登入頁：已登入但不是管理員時顯示中文說明與登出', () => {
  const page = read('src/app/admin/login/page.tsx')
  assert.match(page, /const \{ user, isAdmin, diag \} = await getCurrentAdmin\(\)/)
  assert.match(page, /signedInNotAdmin = !!user && !isAdmin/)
  assert.match(page, /這個帳號沒有後台權限，請改用管理員帳號登入。/)
  assert.doesNotMatch(page, /requireAdminPage/)
  const btn = read('src/app/admin/login/AdminSignOutButton.tsx')
  assert.match(btn, /auth\.signOut\(\{ scope: 'local' \}\)/)
  assert.match(read('src/app/admin/login/LoginForm.tsx'), /window\.location\.assign\('\/admin'\)/)
  assert.match(btn, /window\.location\.href = '\/admin\/login'/)
  // 守門仍把非管理員送到 /admin/login
  assert.match(read('src/lib/supabase/requireAdminPage.ts'), /redirect\('\/admin\/login'\)/)
})

test('callback 用 safeNextPath、失敗走中文錯誤頁', () => {
  const cb = read('src/app/auth/callback/route.ts')
  assert.match(cb, /safeNextPath\(url\.searchParams\.get\('next'\)\)/)
  assert.match(cb, /exchangeCodeForSession\(code\)/)
  assert.match(cb, /authErrorPath\(/)
  assert.doesNotMatch(cb, /function sanitizeNextPath/)
  assert.match(read('src/app/login/page.tsx'), /safeNextPath\(raw, '\/me'\)/)
  assert.doesNotMatch(read('src/app/login/page.tsx'), /登入失敗：\{error\}/)
})

test('/auth/confirm：打開頁面不驗證，按按鈕（POST）才 verifyOtp', () => {
  const page = read('src/app/auth/confirm/page.tsx')
  assert.doesNotMatch(page, /supabase\.auth|getSupabaseServerClient|\.verifyOtp\(/)
  assert.match(page, /method="post" action="\/auth\/confirm\/verify"/)
  const route = read('src/app/auth/confirm/verify/route.ts')
  assert.match(route, /export async function POST/)
  assert.match(route, /verifyOtp\(\{ type, token_hash: tokenHash \}\)/)
  assert.match(route, /isSameOrigin\(request\)/)
  assert.match(route, /origin === 'null'/)
  assert.match(route, /transient/)
  const getHandler = route.split('export async function GET')[1]
  assert.ok(getHandler, '應有 GET（只轉回確認頁）')
  assert.doesNotMatch(getHandler, /verifyOtp/)
  assert.match(route, /safeNextPath\(/)
})

test('錯誤頁中文、有重新寄送，忘記密碼頁會顯示過期提示', () => {
  assert.ok(existsSync(new URL('../src/app/auth/error/page.tsx', import.meta.url)))
  const details = read('src/app/auth/error/AuthErrorDetails.tsx')
  assert.match(details, /重新寄送/)
  assert.match(details, /window\.location\.hash/)
  assert.doesNotMatch(details, /dangerouslySetInnerHTML/)
  assert.match(read('src/app/forgot-password/page.tsx'), /<ForgotPasswordForm notice=\{notice\} \/>/)
  const fp = read('src/app/forgot-password/ForgotPasswordForm.tsx')
  assert.match(fp, /resetPasswordForEmail/)
  assert.match(fp, /\/auth\/callback\?next=\$\{encodeURIComponent\('\/reset-password'\)\}/)
})

test('中介層仍不擋路由（只刷新登入狀態）', () => {
  const mw = read('src/middleware.ts')
  assert.doesNotMatch(mw, /NextResponse\.redirect/)
})
