// 追蹤寫入權限收緊（migration 077）守門：
//   - 077 只動 user_follows 的表權限：INSERT 只放 (user_id, idol_id)、收回 UPDATE／TRUNCATE／REFERENCES／TRIGGER、anon 全收回
//   - 不動 SELECT／DELETE、不動 RLS policy、不動 service_role、不碰其他表
//   - 網站寫 user_follows 的地方只有 appState 的 insert({ user_id, idol_id }) 與 delete，沒有 upsert／update
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

const root = new URL('../', import.meta.url)
const read = (p) => readFileSync(new URL(p, root), 'utf8')
const MIGRATION = 'supabase/migrations/077_user_follows_insert_columns.sql'

test('077 只有一支，且編號沒被別的檔案用掉', () => {
  const names = readdirSync(new URL('supabase/migrations/', root)).filter((n) => /^077_/.test(n))
  assert.deepEqual(names, ['077_user_follows_insert_columns.sql'])
})

test('077 的 SQL 內容只收緊 user_follows 權限', () => {
  const body = read(MIGRATION).replace(/^\s*--.*$/gm, '').replace(/\s+/g, ' ').trim()
  const statements = body.split(';').map((s) => s.trim()).filter(Boolean)
  assert.deepEqual(statements, [
    'BEGIN',
    'REVOKE INSERT ON public.user_follows FROM authenticated',
    'GRANT INSERT (user_id, idol_id) ON public.user_follows TO authenticated',
    'REVOKE UPDATE, TRUNCATE, REFERENCES, TRIGGER ON public.user_follows FROM authenticated',
    'REVOKE ALL ON public.user_follows FROM anon',
    'COMMIT',
    "NOTIFY pgrst, 'reload schema'",
  ])
  assert.doesNotMatch(body, /POLICY|service_role|DELETE|SELECT|created_at|DROP|ALTER/i)
})

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.(ts|tsx|js|mjs)$/.test(name)) out.push(p)
  }
  return out
}

test('網站寫 user_follows 只送 user_id、idol_id（insert），取消追蹤用 delete；沒有 upsert／update', () => {
  const srcDir = new URL('src/', root).pathname
  const writers = []
  for (const file of walk(srcDir)) {
    const text = readFileSync(file, 'utf8')
    const re = /\.from\(\s*['"`]user_follows['"`]\s*\)([\s\S]{0,200})/g
    let m
    while ((m = re.exec(text))) {
      const op = m[1].match(/\.(select|insert|upsert|update|delete)\(/)?.[1]
      writers.push({ file: file.slice(srcDir.length), op, tail: m[1] })
    }
  }
  for (const w of writers) assert.ok(['select', 'insert', 'delete'].includes(w.op), `${w.file} 對 user_follows 用了 ${w.op}`)
  const inserts = writers.filter((w) => w.op === 'insert')
  assert.equal(inserts.length, 1)
  assert.equal(inserts[0].file, 'lib/appState.tsx')
  assert.match(inserts[0].tail, /^\s*\.insert\(\{ user_id: user\.id, idol_id: uuid \}\)/)
  assert.doesNotMatch(inserts[0].tail.split('\n').slice(0, 3).join('\n'), /onConflict|\.select\(/)
  assert.equal(writers.filter((w) => w.op === 'delete').length, 1)
})

test('src/ 裡提到 user_follows 的檔案只有目前已知的幾個（新增寫入路徑要先更新這支守門）', () => {
  const srcDir = new URL('src/', root).pathname
  const files = walk(srcDir).filter((f) => readFileSync(f, 'utf8').includes('user_follows')).map((f) => f.slice(srcDir.length)).sort()
  assert.deepEqual(files, [
    'app/account/settings/AccountSettingsClient.tsx',
    'app/api/account/delete/route.ts',
    'app/api/cron/dispatch-new-event-notifications/route.ts',
    'lib/appState.tsx',
    'lib/ics/supabaseFeedStore.ts',
  ])
})
