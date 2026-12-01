// 執行方式：node scripts/check-fan-stats-refollow-dedupe.mjs
// 不連網、不連庫。核對熱度防刷（migration 079）：
// 1. 新表 user_follow_firsts 只記首次追蹤時間；取消追蹤不刪；再追蹤不改時間。
// 2. 觸發器 SECURITY DEFINER、空 search_path、擁有者 postgres、不給任何角色直接呼叫。
// 3. get_idol_fan_stats 保留 075 的回傳欄位與安全性質；近 30 天／rising 改看首次時間。
// 4. 不改 user_follows 的欄位權限（077 原檔也不動）；網站程式不寫這張新表。
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

const root = new URL('../', import.meta.url)
const cwd = new URL('.', root)
const read = (p) => readFileSync(new URL(p, root), 'utf8')
const MIGRATION = 'supabase/migrations/079_fan_stats_refollow_dedupe.sql'
const MIGRATION_075 = 'supabase/migrations/075_idol_fan_stats.sql'
const MIGRATION_077 = 'supabase/migrations/077_user_follows_insert_columns.sql'

const sql = read(MIGRATION)
const body = sql.replace(/^\s*--.*$/gm, '')
const fn = body.slice(body.indexOf('AS $fn$'), body.lastIndexOf('$fn$;'))
const finalSelect = body.slice(body.lastIndexOf('SELECT r.slug'))

test('079 只有一支，且編號沒被別的檔案用掉', () => {
  const names = readdirSync(new URL('supabase/migrations/', root)).filter((n) => /^079_/.test(n))
  assert.deepEqual(names, ['079_fan_stats_refollow_dedupe.sql'])
})

test('075 與 077 原檔沒有被這支改到', () => {
  const base = execFileSync('git', ['merge-base', 'origin/main', 'HEAD'], { cwd, encoding: 'utf8' }).trim()
  const changed = execFileSync('git', ['diff', '--name-only', base, '--', MIGRATION_075, MIGRATION_077], { cwd, encoding: 'utf8' }).trim()
  assert.equal(changed, '')
})

test('079 新增首次追蹤表，權限全收回、開 RLS、沒有 policy、沒有給任何角色 GRANT', () => {
  assert.match(body, /CREATE TABLE IF NOT EXISTS public\.user_follow_firsts\s*\(/)
  assert.match(body, /user_id\s+uuid\s+NOT NULL REFERENCES auth\.users \(id\) ON DELETE CASCADE/)
  assert.match(body, /idol_id\s+uuid\s+NOT NULL REFERENCES public\.idols \(id\) ON DELETE CASCADE/)
  assert.match(body, /first_followed_at\s+timestamptz\s+NOT NULL DEFAULT now\(\)/)
  assert.match(body, /PRIMARY KEY \(user_id, idol_id\)/)
  assert.match(body, /ALTER TABLE public\.user_follow_firsts OWNER TO postgres/)
  assert.match(body, /ALTER TABLE public\.user_follow_firsts ENABLE ROW LEVEL SECURITY/)
  assert.doesNotMatch(body, /FORCE ROW LEVEL SECURITY/)
  assert.doesNotMatch(body, /CREATE POLICY/)
  assert.match(body, /REVOKE ALL ON TABLE public\.user_follow_firsts FROM PUBLIC, anon, authenticated, service_role/)
  const grants = body.match(/^\s*GRANT\b[^;]*;/gm) ?? []
  assert.deepEqual(grants.map((g) => g.trim()), ['GRANT EXECUTE ON FUNCTION public.get_idol_fan_stats() TO anon;'])
})

test('079 觸發器：AFTER INSERT、用該列 created_at、已有紀錄不改、SECURITY DEFINER、空 search_path、不給直接呼叫', () => {
  assert.match(body, /CREATE OR REPLACE FUNCTION public\.tg_user_follows_record_first\(\)/)
  assert.match(body, /SECURITY DEFINER\s*\nSET search_path = ''/)
  assert.match(body, /ALTER FUNCTION public\.tg_user_follows_record_first\(\) OWNER TO postgres/)
  assert.match(body, /REVOKE ALL ON FUNCTION public\.tg_user_follows_record_first\(\) FROM PUBLIC, anon, authenticated, service_role/)
  assert.match(body, /INSERT INTO public\.user_follow_firsts \(user_id, idol_id, first_followed_at\)\s+VALUES \(NEW\.user_id, NEW\.idol_id, NEW\.created_at\)\s+ON CONFLICT \(user_id, idol_id\) DO NOTHING/)
  assert.match(body, /DROP TRIGGER IF EXISTS trg_user_follows_record_first ON public\.user_follows/)
  assert.match(body, /CREATE TRIGGER trg_user_follows_record_first\s+AFTER INSERT ON public\.user_follows\s+FOR EACH ROW\s+EXECUTE FUNCTION public\.tg_user_follows_record_first\(\)/)
  assert.doesNotMatch(body, /ON CONFLICT[\s\S]{0,80}DO UPDATE/i)
  // 回填用現有追蹤的 created_at，撞到已有列不覆寫
  assert.match(body, /INSERT INTO public\.user_follow_firsts \(user_id, idol_id, first_followed_at\)\s+SELECT f\.user_id, f\.idol_id, f\.created_at\s+FROM public\.user_follows f\s+ON CONFLICT \(user_id, idol_id\) DO NOTHING/)
})

test('079 不改 user_follows 的欄位、policy、077 權限', () => {
  assert.doesNotMatch(body, /GRANT\b[^;]*\buser_follows/i)
  assert.doesNotMatch(body, /REVOKE\b[^;]*\buser_follows/i)
  assert.doesNotMatch(body, /ALTER TABLE public\.user_follows\b/)
  assert.doesNotMatch(body, /CREATE POLICY|DROP POLICY|ALTER POLICY/)
  assert.doesNotMatch(body, /DROP TABLE/)
})

test('get_idol_fan_stats 保留 075 的回傳欄位與安全性質，近 30 天改看首次追蹤時間', () => {
  assert.match(body, /CREATE OR REPLACE FUNCTION public\.get_idol_fan_stats\(\)\s*\nRETURNS TABLE \(idol_slug text, follower_count_rounded integer, heat_tier text\)/)
  assert.match(body, /LANGUAGE sql\s*\nSTABLE\s*\nSECURITY DEFINER\s*\nSET search_path = ''/)
  assert.match(body, /ALTER FUNCTION public\.get_idol_fan_stats\(\) OWNER TO postgres;/)
  assert.match(body, /REVOKE ALL ON FUNCTION public\.get_idol_fan_stats\(\) FROM PUBLIC, anon, authenticated, service_role;/)
  assert.match(body, /GRANT EXECUTE ON FUNCTION public\.get_idol_fan_stats\(\) TO anon;/)
  assert.match(finalSelect, /WHEN r\.total < 10\s+THEN NULL/)
  const heatCase = finalSelect.slice(finalSelect.indexOf("'top10'") - 200, finalSelect.indexOf("'top10'"))
  assert.match(heatCase, /CASE\s+WHEN r\.total < 10 THEN NULL\s+WHEN r\.score >= 10/)
  assert.match(finalSelect, /\(r\.total \/ 10\) \* 10/)
  assert.match(finalSelect, /\(r\.total \/ 100\) \* 100/)
  assert.match(body, /COALESCE\(fo\.recent, 0\) \* 2 \+ COALESCE\(wa\.upcoming_wants, 0\) AS score/)
  assert.match(body, /WHERE w\.user_id IS NOT NULL\s+AND w\.created_at < t\.cutoff/)
  assert.match(body, /e\.is_published = true/)
  assert.match(body, /e\.trust_level IN \('official', 'media', 'aggregator'\)/)
  assert.match(body, /e\.status <> 'cancelled'/)
  assert.match(body, /COALESCE\(e\.end_date, e\.date\) >= t\.d/)
  assert.match(body, /i\.is_active = true/)
  assert.match(body, /date_trunc\('day', pg_catalog\.now\(\) AT TIME ZONE 'Asia\/Taipei'\) AT TIME ZONE 'Asia\/Taipei'\) AS cutoff/)
  assert.doesNotMatch(body.slice(body.indexOf('AS $fn$')), /pg_catalog\.now\(\) - interval/, '新增追蹤要以 cutoff 為基準，不能用 now()')
  assert.deepEqual([...new Set(finalSelect.match(/'[a-z0-9]+'/g))].sort(), ["'rising'", "'top10'"])
  assert.doesNotMatch(finalSelect, /user_id|device_hash|r\.score\s*(,|$)|r\.total\s*(,|$)|r\.recent\s*(,|$)/m)

  // 總人數仍看目前還在追蹤、且 created_at 在 cutoff 之前
  assert.match(fn, /WHERE x\.created_at < t\.cutoff/)
  // 近 30 天／前一個 30 天看首次時間（缺列時退回 created_at）
  assert.match(fn, /COALESCE\(ff\.first_followed_at, f\.created_at\) AS origin_at/)
  assert.match(fn, /LEFT JOIN public\.user_follow_firsts ff\s+ON ff\.user_id = f\.user_id AND ff\.idol_id = f\.idol_id/)
  assert.match(fn, /x\.origin_at >= t\.cutoff - interval '30 days'\s+AND x\.origin_at <\s+t\.cutoff/)
  assert.match(fn, /x\.origin_at >= t\.cutoff - interval '60 days'\s+AND x\.origin_at <\s+t\.cutoff - interval '30 days'/)
  // 不能再只靠 user_follows.created_at 算 recent（那就是可以被取消再追蹤刷的舊算法）
  assert.doesNotMatch(fn, /f\.created_at >= t\.cutoff - interval '30 days'/)
})

test('函式裡用到的表都寫 public. 前綴（search_path 是空的）', () => {
  for (const table of ['idols', 'user_follows', 'user_follow_firsts', 'event_wants', 'events']) {
    const bare = fn.match(new RegExp(`(?:FROM|JOIN)\\s+(?!public\\.)${table}\\b`, 'g'))
    assert.equal(bare, null, `${table} 沒寫 public.`)
  }
  assert.doesNotMatch(fn, /auth\.uid\(\)|auth\.users/)
  assert.doesNotMatch(fn, /::date\b/)
})

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.(ts|tsx|js|mjs)$/.test(name)) out.push(p)
  }
  return out
}

test('網站程式不提到 user_follow_firsts，也不改追蹤寫入方式', () => {
  const srcDir = new URL('src/', root).pathname
  const hits = walk(srcDir).filter((f) => readFileSync(f, 'utf8').includes('user_follow_firsts'))
  assert.deepEqual(hits, [], `程式不該提到 user_follow_firsts：${hits.join(', ')}`)
})
