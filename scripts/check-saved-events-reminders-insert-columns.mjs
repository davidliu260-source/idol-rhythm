// 收藏活動與提醒寫入權限收緊（migration 080）守門：
//   - 080 只動 saved_events／reminders 的表權限：
//       saved_events INSERT 只放 (user_id, event_id)
//       reminders INSERT 只放 (user_id, event_id, type)
//       兩張表都收回 UPDATE／TRUNCATE／REFERENCES／TRIGGER，anon 全收回
//   - 不動 SELECT／DELETE、不動 RLS policy、不動 service_role、不碰其他表
//   - 網站：收藏／提醒由 appState 用 authenticated insert／delete，不送 created_at／is_sent，沒有 upsert／update
//   - 寄提醒排程用 service_role 只 update({ is_sent: true })
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

const root = new URL('../', import.meta.url)
const read = (p) => readFileSync(new URL(p, root), 'utf8')
const MIGRATION = 'supabase/migrations/080_saved_events_reminders_insert_columns.sql'

test('080 只有一支，且編號沒被別的檔案用掉', () => {
  const names = readdirSync(new URL('supabase/migrations/', root)).filter((n) => /^080_/.test(n))
  assert.deepEqual(names, ['080_saved_events_reminders_insert_columns.sql'])
})

test('080 的 SQL 內容只收緊 saved_events／reminders 權限', () => {
  const body = read(MIGRATION).replace(/^\s*--.*$/gm, '').replace(/\s+/g, ' ').trim()
  const statements = body.split(';').map((s) => s.trim()).filter(Boolean)
  assert.deepEqual(statements, [
    'BEGIN',
    'REVOKE INSERT ON public.saved_events FROM authenticated',
    'GRANT INSERT (user_id, event_id) ON public.saved_events TO authenticated',
    'REVOKE INSERT ON public.reminders FROM authenticated',
    'GRANT INSERT (user_id, event_id, type) ON public.reminders TO authenticated',
    'REVOKE UPDATE, TRUNCATE, REFERENCES, TRIGGER ON public.saved_events FROM authenticated',
    'REVOKE UPDATE, TRUNCATE, REFERENCES, TRIGGER ON public.reminders FROM authenticated',
    'REVOKE ALL ON public.saved_events FROM anon',
    'REVOKE ALL ON public.reminders FROM anon',
    'COMMIT',
    "NOTIFY pgrst, 'reload schema'",
  ])
  assert.doesNotMatch(body, /POLICY|service_role|DELETE|SELECT|created_at|is_sent|DROP|ALTER/i)
})

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.(ts|tsx|js|mjs)$/.test(name)) out.push(p)
  }
  return out
}

function collectWriters(srcDir, table) {
  const writers = []
  const re = new RegExp(String.raw`\.from\(\s*['"\`]${table}['"\`]\s*\)([\s\S]{0,200})`, 'g')
  for (const file of walk(srcDir)) {
    const text = readFileSync(file, 'utf8')
    let m
    while ((m = re.exec(text))) {
      const op = m[1].match(/\.(select|insert|upsert|update|delete)\(/)?.[1]
      writers.push({ file: file.slice(srcDir.length), op, tail: m[1] })
    }
  }
  return writers
}

test('網站寫 saved_events 只送 user_id、event_id（insert），取消收藏用 delete；沒有 upsert／update', () => {
  const srcDir = new URL('src/', root).pathname
  const writers = collectWriters(srcDir, 'saved_events')
  for (const w of writers) assert.ok(['select', 'insert', 'delete'].includes(w.op), `${w.file} 對 saved_events 用了 ${w.op}`)
  const inserts = writers.filter((w) => w.op === 'insert')
  assert.equal(inserts.length, 1)
  assert.equal(inserts[0].file, 'lib/appState.tsx')
  assert.match(inserts[0].tail, /^\s*\.insert\(\{ user_id: user\.id, event_id: id \}\)/)
  assert.doesNotMatch(inserts[0].tail.split('\n').slice(0, 3).join('\n'), /onConflict|\.select\(|created_at/)
  assert.equal(writers.filter((w) => w.op === 'delete').length, 1)
  assert.equal(writers.filter((w) => w.op === 'select').length, 1)
})

test('網站寫 reminders：會員只 insert user_id、event_id、type，改種類用 delete；排程用 service_role 只改 is_sent', () => {
  const srcDir = new URL('src/', root).pathname
  const writers = collectWriters(srcDir, 'reminders')
  for (const w of writers) {
    assert.ok(['select', 'insert', 'delete', 'update'].includes(w.op), `${w.file} 對 reminders 用了 ${w.op}`)
    assert.notEqual(w.op, 'upsert', `${w.file} 對 reminders 用了 upsert`)
  }

  const inserts = writers.filter((w) => w.op === 'insert')
  assert.equal(inserts.length, 2)
  assert.ok(inserts.every((w) => w.file === 'lib/appState.tsx'))
  const tails = inserts.map((w) => w.tail.replace(/\s+/g, ' ').trim())
  assert.ok(tails.some((t) => /^\.insert\(\{ user_id: userId, event_id: id, type: 'day_before' \}\)/.test(t)))
  assert.ok(tails.some((t) => /^\.insert\(\{ user_id: userId, event_id: id, type \}\)/.test(t)))
  for (const w of inserts) {
    assert.doesNotMatch(w.tail, /onConflict|created_at|is_sent/)
  }

  const deletes = writers.filter((w) => w.op === 'delete')
  assert.equal(deletes.length, 2)
  assert.ok(deletes.every((w) => w.file === 'lib/appState.tsx'))

  const updates = writers.filter((w) => w.op === 'update')
  assert.equal(updates.length, 1)
  assert.equal(updates[0].file, 'app/api/cron/dispatch-reminders/route.ts')
  assert.match(updates[0].tail, /^\s*\.update\(\{ is_sent: true \}\)/)

  const cron = read('src/app/api/cron/dispatch-reminders/route.ts')
  assert.match(cron, /getSupabaseServiceClient\(/)
  assert.doesNotMatch(cron, /getBrowserSupabaseClient\(/)
})

test('src/ 裡提到 saved_events 的檔案只有目前已知的幾個（新增寫入路徑要先更新這支守門）', () => {
  const srcDir = new URL('src/', root).pathname
  const files = walk(srcDir).filter((f) => readFileSync(f, 'utf8').includes('saved_events')).map((f) => f.slice(srcDir.length)).sort()
  assert.deepEqual(files, [
    'app/account/settings/AccountSettingsClient.tsx',
    'app/api/account/delete/route.ts',
    'lib/appState.tsx',
  ])
})

test('src/ 裡用 .from(reminders) 的檔案只有 appState 與寄提醒排程', () => {
  const srcDir = new URL('src/', root).pathname
  const files = walk(srcDir)
    .filter((f) => /\.from\(\s*['"`]reminders['"`]\s*\)/.test(readFileSync(f, 'utf8')))
    .map((f) => f.slice(srcDir.length))
    .sort()
  assert.deepEqual(files, [
    'app/api/cron/dispatch-reminders/route.ts',
    'lib/appState.tsx',
  ])
})

test('080 之後的 migration 不得再把整表 INSERT／UPDATE／ALL 發給 authenticated', () => {
  const later = readdirSync(new URL('supabase/migrations/', root)).filter((n) => {
    const num = Number(n.match(/^(\d+)/)?.[1] ?? 0)
    return n.endsWith('.sql') && num > 80
  })
  const re = /GRANT\s+(INSERT|UPDATE|ALL)(\s+ON\s+TABLE\s+|\s+ON\s+)public\.(saved_events|reminders)\s+TO\s+\S*authenticated/i
  for (const name of later) {
    const body = read(`supabase/migrations/${name}`).replace(/^\s*--.*$/gm, '')
    assert.doesNotMatch(body, re, name)
  }
})
