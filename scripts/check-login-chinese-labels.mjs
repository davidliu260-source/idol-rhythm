// 登入、忘記密碼、重設密碼頁的裝飾英文改成通順繁體中文，不改登入邏輯
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const root = new URL('..', import.meta.url)
const read = (rel) => readFileSync(new URL(rel, root), 'utf8')
const stripComments = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '')

const files = [
  'src/app/login/page.tsx',
  'src/app/login/LoginForm.tsx',
  'src/app/forgot-password/page.tsx',
  'src/app/forgot-password/ForgotPasswordForm.tsx',
  'src/app/reset-password/page.tsx',
  'src/app/reset-password/ResetPasswordForm.tsx',
]
const joined = files.map((rel) => stripComments(read(rel))).join('\n')
for (const banned of [
  'Login / Signup',
  'PRIMARY ACCESS',
  'Primary Access',
  'RECOVERY ACCESS',
  'Reset Link',
  'Reset Request',
  'Temporary Access',
  'New Credentials',
]) {
  assert.doesNotMatch(joined, new RegExp(banned.replaceAll(' ', '\\s+')))
}
// 只擋使用者看得到的裝飾字，不要用 Entry／Session 這種會誤傷程式識別字的子字串
assert.doesNotMatch(joined, />\s*Entry\s*</)
assert.doesNotMatch(joined, />\s*Session\s*</)
assert.doesNotMatch(joined, />\s*Recovery\s*</)
assert.doesNotMatch(joined, /目前 session/)
assert.match(read('src/app/login/page.tsx'), /登入／註冊/)
assert.match(read('src/app/login/LoginForm.tsx'), /快速登入/)
assert.match(read('src/app/forgot-password/page.tsx'), /寄重設信/)
assert.match(read('src/app/forgot-password/ForgotPasswordForm.tsx'), /申請重設/)
assert.match(read('src/app/reset-password/page.tsx'), /暫時登入/)
assert.match(read('src/app/reset-password/page.tsx'), /維持登入狀態/)
assert.match(read('src/app/reset-password/ResetPasswordForm.tsx'), /輸入新密碼/)
console.log('PASS 裝飾英文已換成繁體中文')
console.log('OK 登入頁中文標籤檢查全部通過')
