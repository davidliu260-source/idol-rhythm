// 執行方式：node scripts/check-idol-fan-stats.mjs
// 不連網、不連庫（用假的 fetch 攔截 Supabase RPC）。核對藝人頁「站內追蹤人數與熱度」（藝人主頁豐富化 PR 4，migration 075）：
// 1. 075 函式：SECURITY DEFINER + search_path = ''、只 GRANT 給 anon、不回 user_id／分數、少於 10 人回 NULL、不動任何表／RLS。
// 2. 程式防呆：回傳值再檢查一次（少於 10、不是 10 的倍數、奇怪的標籤一律當成沒有）；文字只出現「N+」與相對標籤。
// 3. 075 未貼（函式不存在）、權限、網路錯誤：回 null、不丟錯，藝人頁整塊不顯示。
// 4. 頁面接上、仍是 ISR 300；元件是伺服器元件、不讀登入資料。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { registerHooks } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const read = (path) => readFileSync(join(ROOT, path), 'utf8')

registerHooks({
  resolve(specifier, context, nextResolve) {
    // react 的 cache() 在 Next 以外不一定有：換成直接呼叫的替身（這裡只測資料流程）
    if (specifier === 'react') return { url: 'stub:react', shortCircuit: true }
    const inProject = !String(context.parentURL ?? '').includes('/node_modules/')
    if (inProject && specifier.startsWith('@/')) {
      return nextResolve(pathToFileURL(join(ROOT, 'src', `${specifier.slice(2)}.ts`)).href, context)
    }
    return nextResolve(
      inProject && specifier.startsWith('.') && !/\.[a-z]+$/i.test(specifier) ? `${specifier}.ts` : specifier,
      context,
    )
  },
  load(url, context, nextLoad) {
    if (url === 'stub:react') return { format: 'module', source: 'export const cache = (fn) => fn', shortCircuit: true }
    return nextLoad(url, context)
  },
})

let failed = 0
async function check(name, fn) {
  try {
    await fn()
    console.log(`PASS ${name}`)
  } catch (err) {
    failed++
    console.log(`FAIL ${name}\n  ${err?.message ?? err}`)
  }
}

process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://supabase.invalid'
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon-key-for-check-only'
let rpcResponse = () => [200, []]
const rpcCalls = []
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === 'string' ? input : input.url ?? input.toString())
  if (url.pathname === '/rest/v1/rpc/get_idol_fan_stats') {
    rpcCalls.push({ method: init?.method ?? 'GET', body: init?.body ?? null })
    const [status, body] = rpcResponse()
    if (status === 'throw') throw new TypeError('fetch failed')
    if (status === 'hang') {
      return new Promise((_, reject) => {
        const signal = init?.signal
        if (!signal) return // 沒帶 signal 就永遠不回（測試會因此失敗）
        signal.addEventListener('abort', () => reject(signal.reason ?? new DOMException('aborted', 'AbortError')))
      })
    }
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  }
  return new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } })
}
const originalWarn = console.warn
const warnings = []
console.warn = (...args) => { warnings.push(args.join(' ')) }

const lib = await import('../src/lib/idolFanStats.ts')
const fetcher = await import('../src/app/idols/[slug]/fanStats.ts')

await check('解析：少於 10、不是 10 的倍數、負數、字串都當成沒有；奇怪的標籤當成沒有', () => {
  const map = lib.parseFanStatsRows([
    { idol_slug: 'twice', follower_count_rounded: 120, heat_tier: 'top10' },
    { idol_slug: 'itzy', follower_count_rounded: null, heat_tier: 'rising' },
    { idol_slug: 'bts', follower_count_rounded: 9, heat_tier: null },
    { idol_slug: 'g-dragon', follower_count_rounded: -10, heat_tier: null },
    { idol_slug: 'riize', follower_count_rounded: 123, heat_tier: 'hot' },
    { idol_slug: 'nct-wish', follower_count_rounded: '120', heat_tier: 'top10' },
    { idol_slug: '', follower_count_rounded: 120 },
    { follower_count_rounded: 120 },
    null,
  ])
  assert.deepEqual(map.get('twice'), { followerCountRounded: 120, heatTier: 'top10' })
  // 人數空白（少於 10）時，就算 RPC 回了標籤也不顯示
  assert.deepEqual(map.get('itzy'), { followerCountRounded: null, heatTier: null })
  assert.deepEqual(map.get('bts'), { followerCountRounded: null, heatTier: null })
  assert.deepEqual(map.get('riize'), { followerCountRounded: null, heatTier: null })
  assert.deepEqual(map.get('nct-wish'), { followerCountRounded: null, heatTier: null })
  assert.deepEqual(map.get('g-dragon'), { followerCountRounded: null, heatTier: null })
  assert.equal(map.size, 6)
  assert.equal(lib.parseFanStatsRows(null).size, 0)
  assert.equal(lib.parseFanStatsRows({}).size, 0)
})

await check('文字：少於 10 人寫「累積中」不出現數字；10 人以上「N+ 位站內會員追蹤」；熱度只有相對標籤', () => {
  assert.equal(lib.FOLLOWER_DISPLAY_MIN, 10)
  assert.equal(lib.formatFollowerLabel({ followerCountRounded: null, heatTier: null }), '站內追蹤人數累積中')
  assert.doesNotMatch(lib.formatFollowerLabel({ followerCountRounded: null, heatTier: null }), /\d/)
  assert.equal(lib.formatFollowerLabel({ followerCountRounded: 10, heatTier: null }), '10+ 位站內會員追蹤')
  assert.equal(lib.formatFollowerLabel({ followerCountRounded: 1200, heatTier: null }), '1,200+ 位站內會員追蹤')
  assert.equal(lib.formatHeatLabel('top10'), '近 30 天站內熱度前 10%')
  assert.equal(lib.formatHeatLabel('rising'), '站內熱度上升中')
  assert.equal(lib.formatHeatLabel(null), null)
  assert.match(lib.HEAT_EXPLANATION, /近 30 天新增追蹤 ×2/)
  assert.match(lib.HEAT_EXPLANATION, /會員/)
  assert.match(lib.HEAT_EXPLANATION, /每天計入一次/)
  assert.match(lib.HEAT_EXPLANATION, /想去/)
})

await check('讀取成功：呼叫 get_idol_fan_stats（POST、不帶參數）並回對照表', async () => {
  rpcResponse = () => [200, [{ idol_slug: 'twice', follower_count_rounded: 30, heat_tier: 'rising' }]]
  rpcCalls.length = 0
  const map = await fetcher.getIdolFanStatsMap()
  assert.deepEqual(map?.get('twice'), { followerCountRounded: 30, heatTier: 'rising' })
  assert.equal(rpcCalls.length, 1)
  assert.equal(rpcCalls[0].method, 'POST')
  assert.ok(rpcCalls[0].body === null || rpcCalls[0].body === undefined || rpcCalls[0].body === '{}', `不該帶參數：${rpcCalls[0].body}`)
})

await check('075 未貼（PGRST202）：回 null、不丟錯、不寫警告', async () => {
  rpcResponse = () => [404, { code: 'PGRST202', message: 'Could not find the function public.get_idol_fan_stats without parameters in the schema cache', details: null, hint: null }]
  warnings.length = 0
  assert.equal(await fetcher.getIdolFanStatsMap(), null)
  assert.equal(warnings.length, 0)
})

await check('權限不足（42501）回 null 但要記警告；其他錯誤、網路錯誤回 null 並只記錯誤代碼', async () => {
  rpcResponse = () => [401, { code: '42501', message: 'permission denied for function get_idol_fan_stats', details: null, hint: null }]
  warnings.length = 0
  assert.equal(await fetcher.getIdolFanStatsMap(), null)
  assert.equal(warnings.length, 1)
  assert.match(warnings[0], /42501/)
  assert.equal(lib.isFanStatsUnavailableError({ code: '42501', message: 'permission denied for function get_idol_fan_stats' }), false)
  assert.equal(lib.isFanStatsUnavailableError({ code: '42883', message: 'function public.get_idol_fan_stats() does not exist' }), true)
  rpcResponse = () => [500, { code: 'XX000', message: 'boom', details: null, hint: null }]
  warnings.length = 0
  assert.equal(await fetcher.getIdolFanStatsMap(), null)
  assert.equal(warnings.length, 1)
  assert.match(warnings[0], /XX000/)
  assert.doesNotMatch(warnings[0], /boom/)
  rpcResponse = () => ['throw']
  assert.equal(await fetcher.getIdolFanStatsMap(), null)
})
await check('RPC 卡住：3 秒逾時回 null，不拖住整頁', async () => {
  assert.equal(fetcher.FAN_STATS_TIMEOUT_MS, 3000)
  rpcResponse = () => ['hang']
  // AbortSignal.timeout 的計時器不會讓 node 保持執行，另外掛一個計時器撐住
  const keepAlive = setTimeout(() => {}, 10_000)
  const started = Date.now()
  try {
    assert.equal(await fetcher.getIdolFanStatsMap(), null)
  } finally {
    clearTimeout(keepAlive)
  }
  const elapsed = Date.now() - started
  assert.ok(elapsed >= 2500 && elapsed < 6000, `逾時時間不對：${elapsed}ms`)
})
console.warn = originalWarn

await check('075：SECURITY DEFINER、search_path 空、只 GRANT EXECUTE 給 anon、不回 user_id／分數、不動表與 RLS', () => {
  const sql = read('supabase/migrations/075_idol_fan_stats.sql')
  const body = sql.replace(/^--.*$/gm, '')
  assert.match(body, /CREATE OR REPLACE FUNCTION public\.get_idol_fan_stats\(\)\s*\nRETURNS TABLE \(idol_slug text, follower_count_rounded integer, heat_tier text\)/)
  assert.match(body, /SECURITY DEFINER\s*\nSET search_path = ''/)
  assert.match(body, /STABLE/)
  assert.match(body, /ALTER FUNCTION public\.get_idol_fan_stats\(\) OWNER TO postgres;/)
  assert.match(body, /REVOKE ALL ON FUNCTION public\.get_idol_fan_stats\(\) FROM PUBLIC, anon, authenticated, service_role;/)
  const grants = body.match(/^\s*GRANT[^;]*;/gm) ?? []
  assert.deepEqual(grants.map((g) => g.trim()), ['GRANT EXECUTE ON FUNCTION public.get_idol_fan_stats() TO anon;'])
  assert.doesNotMatch(body, /\b(CREATE|ALTER|DROP)\s+(TABLE|POLICY|INDEX)\b|\bENABLE ROW LEVEL SECURITY\b|\b(INSERT INTO|UPDATE public\.|DELETE FROM|TRUNCATE)\b/i)
  // 回傳的三欄裡沒有 user_id、device_hash、score
  const finalSelect = body.slice(body.lastIndexOf('SELECT r.slug'))
  assert.doesNotMatch(finalSelect, /user_id|device_hash|r\.score\s*(,|$)|r\.total\s*(,|$)|r\.recent\s*(,|$)/m)
  // 少於 10 人回 NULL，和程式的門檻一致；捨去到 10／100
  assert.match(finalSelect, /WHEN r\.total < 10\s+THEN NULL/)
  // 少於 10 人連熱度標籤也不回（否則「上升中」會洩露少量人數的變化）
  const heatCase = finalSelect.slice(finalSelect.indexOf("'top10'") - 200, finalSelect.indexOf("'top10'"))
  assert.match(heatCase, /CASE\s+WHEN r\.total < 10 THEN NULL\s+WHEN r\.score >= 10/)
  assert.match(finalSelect, /\(r\.total \/ 10\) \* 10/)
  assert.match(finalSelect, /\(r\.total \/ 100\) \* 100/)
  // 熱度：近 30 天新增追蹤 × 2 ＋ 未結束公開活動的想去數；只回 top10／rising
  assert.match(body, /COALESCE\(fo\.recent, 0\) \* 2 \+ COALESCE\(wa\.upcoming_wants, 0\) AS score/)
  assert.match(body, /e\.is_published = true/)
  // 只算登入會員的想去（匿名票可換裝置代碼灌票），且只算到台北今天 00:00 以前
  assert.match(body, /WHERE w\.user_id IS NOT NULL\s+AND w\.created_at < t\.cutoff/)
  assert.match(body, /WHERE f\.created_at < t\.cutoff/)
  assert.match(body, /date_trunc\('day', pg_catalog\.now\(\) AT TIME ZONE 'Asia\/Taipei'\) AT TIME ZONE 'Asia\/Taipei'\) AS cutoff/)
  assert.doesNotMatch(body.slice(body.indexOf('AS $fn$')), /pg_catalog\.now\(\) - interval/, '新增追蹤要以 cutoff 為基準，不能用 now()')
  assert.match(body, /e\.trust_level IN \('official', 'media', 'aggregator'\)/)
  assert.match(body, /e\.status <> 'cancelled'/)
  assert.match(body, /COALESCE\(e\.end_date, e\.date\) >= t\.d/)
  assert.match(body, /i\.is_active = true/)
  assert.deepEqual([...new Set(finalSelect.match(/'[a-z0-9]+'/g))].sort(), ["'rising'", "'top10'"])
})

await check('075：所有表都寫 public. 前綴（search_path 是空的）', () => {
  const body = read('supabase/migrations/075_idol_fan_stats.sql').replace(/^--.*$/gm, '')
  const fn = body.slice(body.indexOf('AS $fn$'), body.lastIndexOf('$fn$;'))
  for (const table of ['idols', 'user_follows', 'event_wants', 'events']) {
    const bare = fn.match(new RegExp(`(?:FROM|JOIN)\\s+(?!public\\.)${table}\\b`, 'g'))
    assert.equal(bare, null, `${table} 沒寫 public.`)
  }
  assert.doesNotMatch(fn, /auth\.uid\(\)|auth\.users/)
  // 型別轉換也寫完整（integer／interval 是關鍵字，不受 search_path 影響）
  assert.doesNotMatch(fn, /::date\b/)
})

await check('前台元件：伺服器元件、不讀登入資料、讀不到就不顯示；頁面接上、仍是 ISR 300', () => {
  const comp = read('src/app/idols/[slug]/IdolFanStats.tsx')
  assert.doesNotMatch(comp, /^['"]use client['"]/m)
  assert.match(comp, /if \(!stats\) return null/)
  assert.match(comp, /formatFollowerLabel\(stats\)/)
  assert.match(comp, /formatHeatLabel\(stats\.heatTier\)/)
  assert.doesNotMatch(comp, /cookies|headers\(|getSupabaseServerClient|score/)
  const fetch = read('src/app/idols/[slug]/fanStats.ts')
  assert.match(fetch, /getSupabaseClient\(\)/)
  assert.doesNotMatch(fetch, /getSupabaseServerClient|cookies|service_role|SERVICE_ROLE/)
  assert.match(fetch, /rpc\('get_idol_fan_stats'\)\.abortSignal\(AbortSignal\.timeout\(FAN_STATS_TIMEOUT_MS\)\)/)
  const page = read('src/app/idols/[slug]/page.tsx')
  assert.match(page, /import IdolFanStats from '\.\/IdolFanStats'/)
  assert.match(page, /<FollowIdolButton idolSlug=\{idol\.id\} idolName=\{idol\.name\} \/>\n\s*<IdolFanStats slug=\{idol\.id\} \/>/)
  assert.match(page, /export const revalidate = 300/)
})

await check('程式沒有 import migration 檔', () => {
  for (const f of ['src/lib/idolFanStats.ts', 'src/app/idols/[slug]/fanStats.ts', 'src/app/idols/[slug]/IdolFanStats.tsx']) {
    assert.doesNotMatch(read(f), /migrations\//)
  }
})

console.log(failed ? `\n${failed} 項失敗` : '\n全部通過')
process.exit(failed ? 1 : 0)
