// 執行方式：node scripts/check-idol-members.mjs
// 不連網、不連庫（用假的 fetch 攔截 Supabase 請求）。核對藝人成員資料（藝人主頁豐富化 PR 5，migration 076）：
// 1. 076：RLS 開、公開只讀在籍成員且藝人上架中、只有 admin 能寫、表權限先全收回再只給需要的、沒有任何照片欄位、不動 idols。
// 2. 程式規則和 076 的 CHECK 一致；後台輸入檢查；顯示格式（生日、國籍、字母頭像）。
// 3. 成員人數：有填在籍成員才用表裡人數；solo 與沒填的沿用 member_count（Super Junior／solo 的 NULL 不變）。
// 4. 076 未貼、錯誤、逾時：前台回空陣列、不丟錯；頁面仍是 ISR 300。
// 5. 後台：先驗 admin、更新／刪除限定同一位藝人、確認真的改到一列。
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { registerHooks } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const read = (path) => readFileSync(join(ROOT, path), 'utf8')

registerHooks({
  resolve(specifier, context, nextResolve) {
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
let response = () => [200, []]
const requests = []
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === 'string' ? input : input.url ?? input.toString())
  if (url.pathname === '/rest/v1/idol_members') {
    requests.push(url)
    const [status, body] = response()
    if (status === 'hang') {
      return new Promise((_, reject) => {
        const signal = init?.signal
        if (!signal) return
        // 和真的 fetch 一樣：已經中止的 signal 立刻失敗（postgrest-js 逾時後會用同一個 signal 重試）
        if (signal.aborted) return reject(signal.reason ?? new DOMException('aborted', 'AbortError'))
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

const lib = await import('../src/lib/idolMembers.ts')
const fetcher = await import('../src/app/idols/[slug]/members.ts')

await check('資料列轉換：藝名必填、壞欄位當成沒有、依順序排序', () => {
  const rows = [
    { id: 'b', stage_name: 'MOMO', native_name: '모모', position: null, birth_date: '1996-11-09', nationality: 'JP', sort_order: 3 },
    { id: 'a', stage_name: ' NAYEON ', native_name: '나연', position: '主唱', birth_date: '1995-09-22', nationality: 'KR', sort_order: 1 },
    { id: 'c', stage_name: 'X', native_name: 'x'.repeat(61), position: '', birth_date: '1995-02-30', nationality: 'kr', sort_order: 'no' },
    { id: 'd', stage_name: '   ' },
    { stage_name: 'NOID' },
  ]
  const members = lib.sortIdolMembers(rows.map(lib.rowToIdolMember).filter(Boolean))
  assert.deepEqual(members.map((m) => m.id), ['c', 'a', 'b'])
  assert.equal(members[1].stageName, 'NAYEON')
  assert.deepEqual(members[0], { id: 'c', stageName: 'X', nativeName: null, position: null, birthDate: null, nationality: null, sortOrder: 0 })
})

await check('顯示：字母頭像、生日、國籍', () => {
  assert.equal(lib.memberInitial('nayeon'), 'N')
  assert.equal(lib.memberInitial('I.N'), 'I')
  assert.equal(lib.memberInitial('나연'), '나')
  assert.equal(lib.formatMemberBirthDate('1995-09-22'), '1995 年 9 月 22 日')
  assert.equal(lib.formatMemberBirthDate('1995-13-01'), null)
  assert.equal(lib.formatNationality('KR'), '韓國')
  assert.equal(lib.formatNationality('TW'), '台灣')
  assert.equal(lib.formatNationality('kr'), null)
  assert.equal(lib.formatNationality(null), null)
})

await check('成員人數：有在籍成員用表裡人數；solo、沒填沿用 member_count（NULL 維持 NULL）', () => {
  const two = [{ id: '1' }, { id: '2' }]
  assert.equal(lib.resolveMemberCount({ type: 'group', memberCount: 9 }, two), 2)
  assert.equal(lib.resolveMemberCount({ type: 'group', memberCount: 9 }, []), 9)
  assert.equal(lib.resolveMemberCount({ type: 'group', memberCount: undefined }, []), null) // 例：Super Junior
  assert.equal(lib.resolveMemberCount({ type: 'solo', memberCount: undefined }, two), null)
})

await check('後台輸入檢查：藝名必填、長度、生日、國籍兩碼、順序、https 來源', () => {
  const ok = lib.normalizeIdolMemberInput({ stageName: ' NAYEON ', nativeName: '나연', position: '', birthDate: '1995-09-22', nationality: 'kr', sortOrder: '1', isActive: true, sourceUrl: 'https://twice.jype.com/profile' })
  assert.deepEqual(ok, { value: { stage_name: 'NAYEON', native_name: '나연', position: null, birth_date: '1995-09-22', nationality: 'KR', sort_order: 1, is_active: true, source_url: 'https://twice.jype.com/profile' } })
  const bad = (input) => assert.ok('error' in lib.normalizeIdolMemberInput(input), JSON.stringify(input))
  bad({ stageName: '' })
  bad({ stageName: 'x'.repeat(61) })
  bad({ stageName: 'A', birthDate: '1995-02-30' })
  bad({ stageName: 'A', birthDate: '1939-12-31' })
  bad({ stageName: 'A', nationality: 'KOR' })
  bad({ stageName: 'A', sortOrder: '1000' })
  bad({ stageName: 'A', sortOrder: '1.5' })
  bad({ stageName: 'A', sourceUrl: 'http://twice.jype.com/' })
  bad({ stageName: 'A', sourceUrl: 'javascript:alert(1)' })
  bad({ stageName: 'A', isActive: 'yes' })
  bad({ stageName: 123 })
  bad(null)
  bad([])
})

await check('076 未貼判斷：42P01／PGRST205 算；權限錯誤不算', () => {
  assert.equal(lib.isMissingMembersTableError({ code: '42P01', message: 'relation "public.idol_members" does not exist' }), true)
  assert.equal(lib.isMissingMembersTableError({ code: 'PGRST205', message: "Could not find the table 'public.idol_members' in the schema cache" }), true)
  assert.equal(lib.isMissingMembersTableError({ code: '42501', message: 'permission denied for table idol_members' }), false)
  assert.equal(lib.isMissingMembersTableError(null), false)
})

await check('前台讀取：只讀這位藝人的在籍成員、不讀照片欄位；回傳排序好的成員', async () => {
  response = () => [200, [
    { id: 'm2', stage_name: 'JEONGYEON', native_name: '정연', position: null, birth_date: '1996-11-01', nationality: null, sort_order: 2, idols: { slug: 'twice' } },
    { id: 'm1', stage_name: 'NAYEON', native_name: '나연', position: null, birth_date: '1995-09-22', nationality: null, sort_order: 1, idols: { slug: 'twice' } },
  ]]
  requests.length = 0
  const members = await fetcher.getIdolMembersForPage('twice')
  assert.deepEqual(members.map((m) => m.stageName), ['NAYEON', 'JEONGYEON'])
  const url = requests.at(-1)
  assert.equal(url.searchParams.get('idols.slug'), 'eq.twice')
  assert.equal(url.searchParams.get('is_active'), 'eq.true')
  assert.equal(url.searchParams.get('limit'), '50')
  assert.match(url.searchParams.get('select'), /idols!inner\(slug\)/)
  assert.doesNotMatch(url.searchParams.get('select'), /avatar|image|photo|source_url/)
})

await check('076 未貼回空陣列不記警告；其他錯誤回空陣列只記代碼；卡住 3 秒逾時', async () => {
  response = () => [404, { code: 'PGRST205', message: "Could not find the table 'public.idol_members' in the schema cache", details: null, hint: null }]
  warnings.length = 0
  assert.deepEqual(await fetcher.getIdolMembersForPage('twice'), [])
  assert.equal(warnings.length, 0)
  response = () => [500, { code: 'XX000', message: 'boom', details: null, hint: null }]
  assert.deepEqual(await fetcher.getIdolMembersForPage('twice'), [])
  assert.equal(warnings.length, 1)
  assert.match(warnings[0], /XX000/)
  assert.doesNotMatch(warnings[0], /boom/)
  assert.equal(fetcher.MEMBERS_TIMEOUT_MS, 3000)
  response = () => ['hang']
  const keepAlive = setTimeout(() => {}, 10_000)
  const started = Date.now()
  try {
    assert.deepEqual(await fetcher.getIdolMembersForPage('twice'), [])
  } finally {
    clearTimeout(keepAlive)
  }
  const elapsed = Date.now() - started
  assert.ok(elapsed >= 2500 && elapsed < 6000, `逾時時間不對：${elapsed}ms`)
})
console.warn = originalWarn

const sql = read('supabase/migrations/076_idol_members.sql')
const body = sql.replace(/^--.*$/gm, '')

await check('076：欄位只有舞台資訊、沒有任何照片／頭像欄位、不動 idols 與 member_count', () => {
  const table = body.slice(body.indexOf('CREATE TABLE IF NOT EXISTS public.idol_members'), body.indexOf('COMMENT ON TABLE'))
  const columns = [...table.matchAll(/^\s{2}([a-z_]+)\s+(uuid|text|date|smallint|boolean|timestamptz)\b/gm)].map((m) => m[1])
  assert.deepEqual(columns, ['id', 'idol_id', 'stage_name', 'native_name', 'position', 'birth_date', 'nationality', 'sort_order', 'is_active', 'source_url', 'created_at', 'updated_at'])
  const noComment = body.replace(/COMMENT ON TABLE[\s\S]*?';/, '')
  assert.doesNotMatch(noComment, /avatar|image|photo|height|weight|blood|mbti|real_name/i)
  assert.doesNotMatch(body, /ALTER TABLE public\.idols\b|member_count|UPDATE public\.idols|INSERT INTO|DELETE FROM|DROP TABLE/i)
  assert.match(body, /idol_id\s+uuid\s+NOT NULL REFERENCES public\.idols \(id\) ON DELETE CASCADE/)
  assert.match(body, /CONSTRAINT idol_members_idol_stage_name_key UNIQUE \(idol_id, stage_name\)/)
})

await check('076：CHECK 和程式規則一致', () => {
  assert.match(body, new RegExp(`char_length\\(stage_name\\) BETWEEN 1 AND ${lib.MEMBER_TEXT_MAX}`))
  assert.match(body, new RegExp(`char_length\\(native_name\\) BETWEEN 1 AND ${lib.MEMBER_TEXT_MAX}`))
  assert.match(body, new RegExp(`char_length\\(position\\) BETWEEN 1 AND ${lib.MEMBER_TEXT_MAX}`))
  assert.match(body, new RegExp(`birth_date BETWEEN DATE '${lib.MEMBER_BIRTH_MIN}' AND DATE '${lib.MEMBER_BIRTH_MAX}'`))
  assert.match(body, new RegExp(`sort_order BETWEEN 0 AND ${lib.MEMBER_SORT_MAX}`))
  const nat = body.match(/nationality ~ '([^']+)'/)[1]
  assert.equal(nat, lib.NATIONALITY_PATTERN.source)
  assert.match(body, new RegExp(`char_length\\(source_url\\) <= ${lib.MEMBER_SOURCE_URL_MAX}`))
  // 近似等價：JS 的 \s 比 Postgres 的 [:space:] 多擋幾個 Unicode 空白（前端較嚴），其餘一字不差
  const src = body.match(/source_url ~ '((?:[^']|'')*)'/)[1].replace(/''/g, "'").replace('[:space:]', '\\s')
  assert.equal(src, lib.SOURCE_URL_PATTERN.source.replace(/\\\//g, '/'))
})

await check('076：RLS 開、公開只讀在籍成員且藝人上架、admin 才能寫、表權限只給需要的', () => {
  assert.match(body, /ALTER TABLE public\.idol_members ENABLE ROW LEVEL SECURITY;/)
  const pub = body.slice(body.indexOf('CREATE POLICY "idol_members: public read active"'), body.indexOf('DROP POLICY IF EXISTS "idol_members: admin_users select"'))
  assert.match(pub, /FOR SELECT\s+TO anon, authenticated/)
  assert.match(pub, /is_active = true\s+AND EXISTS \(SELECT 1 FROM public\.idols i WHERE i\.id = idol_members\.idol_id AND i\.is_active = true\)/)
  const admin = 'EXISTS (SELECT 1 FROM public.admin_users a WHERE a.user_id = auth.uid() AND a.is_active = true)'
  for (const op of ['select', 'insert', 'update', 'delete']) {
    const start = body.indexOf(`CREATE POLICY "idol_members: admin_users ${op}"`)
    assert.ok(start > 0, `缺 admin ${op} policy`)
    const policy = body.slice(start, body.indexOf(';', start))
    assert.match(policy, new RegExp(`FOR ${op.toUpperCase()}\\s+TO authenticated`))
    assert.ok(policy.includes(admin), `${op} policy 要檢查 admin_users`)
  }
  const policies = body.match(/CREATE POLICY/g) ?? []
  assert.equal(policies.length, 5, '只能有 5 條 policy')
  assert.doesNotMatch(body, /TO anon[^;]*(INSERT|UPDATE|DELETE)|FOR (INSERT|UPDATE|DELETE|ALL)\s+TO anon|FOR ALL/)
  assert.match(body, /REVOKE ALL ON TABLE public\.idol_members FROM PUBLIC, anon, authenticated, service_role;/)
  const grants = (body.match(/^GRANT[\s\S]*?;/gm) ?? []).map((g) => g.replace(/\s+/g, ' ').trim())
  assert.deepEqual(grants, [
    'GRANT SELECT ON TABLE public.idol_members TO anon, authenticated;',
    'GRANT INSERT (idol_id, stage_name, native_name, position, birth_date, nationality, sort_order, is_active, source_url) ON TABLE public.idol_members TO authenticated;',
    'GRANT UPDATE (stage_name, native_name, position, birth_date, nationality, sort_order, is_active, source_url) ON TABLE public.idol_members TO authenticated;',
    'GRANT DELETE ON TABLE public.idol_members TO authenticated;',
  ])
  assert.match(body, /EXECUTE FUNCTION public\.set_updated_at\(\)/)
})

await check('前台元件：伺服器元件、不顯示任何照片、只用字母頭像；solo／沒成員不顯示；頁面仍是 ISR 300', () => {
  const comp = read('src/app/idols/[slug]/IdolMembersSection.tsx')
  assert.doesNotMatch(comp, /^['"]use client['"]/m)
  assert.doesNotMatch(comp, /<img|<Image|avatarUrl|backgroundImage|url\(/)
  assert.match(comp, /memberInitial\(member\.stageName\)/)
  assert.match(comp, /if \(idol\.type === 'solo' \|\| members\.length === 0\) return null/)
  const page = read('src/app/idols/[slug]/page.tsx')
  assert.match(page, /getIdolMembersForPage\(slug\)/)
  assert.match(page, /const memberCount = resolveMemberCount\(idol, members\)/)
  assert.match(page, /<IdolMembersSection idol=\{idol\} members=\{members\} \/>/)
  assert.doesNotMatch(page, /idol\.memberCount/, '成員人數要統一用 resolveMemberCount')
  assert.match(page, /export const revalidate = 300/)
  const fetch = read('src/app/idols/[slug]/members.ts')
  assert.match(fetch, /getSupabaseClient\(\)/)
  assert.doesNotMatch(fetch, /getSupabaseServerClient|cookies|service_role|SERVICE_ROLE/)
})

await check('後台：先驗 admin；更新／刪除限定同一位藝人並確認改到一列；不碰 member_count 與照片', () => {
  const action = read('src/app/admin/idols/[id]/members/membersActions.ts')
  assert.match(action, /^'use server'/)
  const prep = action.slice(action.indexOf('async function prepare'), action.indexOf('function refresh'))
  assert.ok(prep.indexOf('getCurrentAdmin()') < prep.indexOf('getSupabaseServerClient()'), '先驗 admin')
  assert.match(prep, /if \(!isAdmin\) return \{ error/)
  for (const fn of ['updateIdolMember', 'deleteIdolMember']) {
    const start = action.indexOf(`export async function ${fn}`)
    const block = action.slice(start, action.indexOf('\n}\n', start))
    assert.match(block, /\.eq\('id', memberId\)\s*\.eq\('idol_id', idolId\)\s*\.select\('id'\)/, `${fn} 要限定同一位藝人並確認改到一列`)
    assert.match(block, /if \(!data \|\| data\.length === 0\) return \{ error/)
  }
  assert.match(action, /\.insert\(\{ idol_id: idolId, \.\.\.normalized\.value \}\)/)
  const describe = action.slice(action.indexOf('function describeError'), action.indexOf('type ServerClient'))
  assert.doesNotMatch(describe.split('\n').filter((l) => /return/.test(l)).join('\n'), /error\.message/, '資料庫原文不能傳回瀏覽器')
  for (const f of ['src/app/admin/idols/[id]/members/membersActions.ts', 'src/app/admin/idols/[id]/members/MembersEditor.tsx', 'src/app/admin/idols/[id]/members/page.tsx', 'src/lib/idolMembers.ts', 'src/app/idols/[slug]/members.ts']) {
    const s = read(f).replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '') // 只看程式，不看註解
    assert.doesNotMatch(s, /member_count|avatar_url|avatar_source|<img|<Image/, f)
    assert.doesNotMatch(s, /migrations\//, f)
  }
  const page = read('src/app/admin/idols/[id]/members/page.tsx')
  assert.ok(page.indexOf('getCurrentAdmin()') < page.indexOf('loadMembers(idol.id)'), '頁面先驗 admin 再讀成員')
  assert.match(read('src/app/admin/idols/[id]/edit/page.tsx'), /href=\{`\/admin\/idols\/\$\{id\}\/members`\}/)
})

await check('migration 編號：076 只有這一支', () => {
  assert.deepEqual(readdirSync(join(ROOT, 'supabase/migrations')).filter((n) => /^076_/.test(n)), ['076_idol_members.sql'])
})

console.log(failed ? `\n${failed} 項失敗` : '\n全部通過')
process.exit(failed ? 1 : 0)
