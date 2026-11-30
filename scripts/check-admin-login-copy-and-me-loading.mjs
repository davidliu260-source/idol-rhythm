// 後台登入頁（及前台登入相關頁）給訪客看的文案不可露出資料表／欄位名稱。
// 「我的頁面／通知／圖鑑」未登入時，載入結束後必須出現登入引導（不是一直卡在載入中）。
// 執行：node scripts/check-admin-login-copy-and-me-loading.mjs
// 只讀程式；不連網、不連資料庫、不讀 .env。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const root = new URL('..', import.meta.url)
const read = (rel) => readFileSync(new URL(rel, root), 'utf8')

const stripComments = (src) =>
  src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '')

// 抽出 JSX 文字與含中文的字串，避免誤傷程式識別字（例如 PGRST116、getSession）。
function visibleCopy(src) {
  const text = stripComments(src)
  const bits = []
  for (const m of text.matchAll(/>([^<{}][^<]*)</g)) {
    const s = m[1].trim()
    if (s) bits.push(s)
  }
  for (const m of text.matchAll(/(['"`])([^'"`]*[\u4e00-\u9fff][^'"`]*)\1/g)) {
    bits.push(m[2])
  }
  return bits.join('\n')
}

const BANNED = /admin_users|event_candidates|crawler_sources|auth\.users|\bis_active\b|\buser_id\b/i

const publicFiles = [
  'src/app/admin/login/page.tsx',
  'src/app/admin/login/LoginForm.tsx',
  'src/app/admin/login/AdminSignOutButton.tsx',
  'src/app/login/page.tsx',
  'src/app/login/LoginForm.tsx',
  'src/app/forgot-password/page.tsx',
  'src/app/forgot-password/ForgotPasswordForm.tsx',
  'src/app/reset-password/page.tsx',
  'src/app/reset-password/ResetPasswordForm.tsx',
]

const loginPage = read('src/app/admin/login/page.tsx')
assert.match(loginPage, /登入後，系統會確認你是不是管理員。/)
assert.doesNotMatch(loginPage, /系統仍會驗證 admin_users/)
assert.doesNotMatch(visibleCopy(loginPage), BANNED)
console.log('PASS 後台登入頁文案已改成白話，沒有資料表名稱')

for (const rel of publicFiles) {
  const copy = visibleCopy(read(rel))
  assert.doesNotMatch(copy, BANNED, `${rel} 給訪客看的文字不可出現資料表或欄位名稱`)
}
console.log('PASS 後台登入與前台登入相關頁的可見文案沒有表名／欄位名')

const dashboard = read('src/app/admin/page.tsx')
assert.doesNotMatch(dashboard, /請確認已加入 admin_users 且 is_active/)
assert.match(dashboard, /這個帳號沒有後台權限，請改用管理員帳號登入。/)
// 正式站診斷區塊仍可能提到表名，但必須包在非正式站條件裡（既有 check-admin-require-login 會再確認）。
const notice = dashboard.slice(0, dashboard.indexOf('Auth 診斷（開發用）'))
assert.doesNotMatch(notice, /admin_users/, '後台總覽給使用者看的提示不可出現 admin_users')
console.log('PASS 後台總覽非管理員提示也不再寫表名（一般訪客本來就會被轉去登入頁）')

function assertLoggedOutPrompt(rel, { loadingText, loginHref }) {
  const src = read(rel)
  assert.match(src, /isUserLoading/)
  assert.match(src, /if \(isUserLoading\) \{\s*return/, `${rel} 身分還在載入時要先 return 載入畫面`)
  assert.match(src, loadingText, `${rel} 要有載入文案`)
  assert.match(src, /if \(!user\)/, `${rel} 要判斷未登入`)
  assert.match(src, loginHref, `${rel} 未登入要連到登入頁`)
  assert.match(src, /登入 \/ 註冊/, `${rel} 未登入要有登入按鈕`)
}

assertLoggedOutPrompt('src/app/me/MeClient.tsx', {
  loadingText: /載入中…/,
  loginHref: /href="\/login\?next=\/me"/,
})
assertLoggedOutPrompt('src/app/notifications/NotificationsClient.tsx', {
  loadingText: /載入中…/,
  loginHref: /href="\/login\?next=\/notifications"/,
})
assertLoggedOutPrompt('src/app/atlas/AtlasClient.tsx', {
  loadingText: /正在整理你的圖鑑|同步帳號與收藏列表中/,
  loginHref: /href="\/login\?next=\/atlas"/,
})
console.log('PASS 我的頁面／通知／圖鑑：載入結束且未登入時會出現登入引導')
