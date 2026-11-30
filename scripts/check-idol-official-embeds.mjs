// 執行方式：node scripts/check-idol-official-embeds.mjs
// 不連網、不連庫（用假的 fetch 攔截 Supabase 與 YouTube oEmbed）。核對藝人頁「官方動態」照片牆（藝人主頁豐富化 PR 6，migration 078）：
// 1. 078：RLS 開、公開只讀上架貼文且藝人上架、只有 admin 能寫、表權限先全收回再只給需要的、added_by 不開放讀、
//    不存任何圖片／縮圖／平台回傳內容、觸發器用 074 官方帳號把關且不提權。
// 2. 網址規則：程式和 078 CHECK 一致；IG／X 帳號必須等於 074 官方帳號；YouTube 用 oEmbed 比對頻道。
// 3. 點了才載入：伺服器端與點擊前不輸出任何第三方腳本、iframe 或縮圖；YouTube 用 youtube-nocookie；X 用 dnt。
// 4. 078 未貼、錯誤、逾時：前台回空陣列、不丟錯；頁面仍是 ISR 300。
// 5. 後台：先驗 admin、只改順序／上架、更新／刪除限定同一位藝人並確認改到一列；錯誤不回傳資料庫原文。
// 6. 網站目前沒有 CSP（不用放行嵌入網域）；日後加 CSP 時這裡會提醒。
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { registerHooks } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { execFileSync } from 'node:child_process'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const read = (path) => readFileSync(join(ROOT, path), 'utf8')
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$|\{\/\*[\s\S]*?\*\/\}/gm, '')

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
let oembed = () => [200, {}]
let xoembed = () => [200, {}]
const xoembedRequests = []
const requests = []
const oembedRequests = []
function hangOrRespond(status, body, init) {
  if (status === 'hang') {
    return new Promise((_, reject) => {
      const signal = init?.signal
      if (!signal) return
      // 和真的 fetch 一樣：已經中止的 signal 立刻失敗
      if (signal.aborted) return reject(signal.reason ?? new DOMException('aborted', 'AbortError'))
      signal.addEventListener('abort', () => reject(signal.reason ?? new DOMException('aborted', 'AbortError')))
    })
  }
  return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }))
}
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === 'string' ? input : input.url ?? input.toString())
  if (url.pathname === '/rest/v1/idol_media_embeds') {
    requests.push(url)
    const [status, body] = response()
    return hangOrRespond(status, body, init)
  }
  if (url.hostname === 'www.youtube.com' && url.pathname === '/oembed') {
    oembedRequests.push({ url, init })
    const [status, body] = oembed()
    return hangOrRespond(status, body, init)
  }
  if (url.hostname === 'publish.x.com' && url.pathname === '/oembed') {
    xoembedRequests.push({ url, init })
    const [status, body] = xoembed()
    return hangOrRespond(status, body, init)
  }
  throw new Error(`unexpected fetch ${url.href}`)
}
const originalWarn = console.warn
const warnings = []
console.warn = (...args) => { warnings.push(args.join(' ')) }

const lib = await import('../src/lib/idolEmbeds.ts')
const fetcher = await import('../src/app/idols/[slug]/embeds.ts')
const yt = await import('../src/app/admin/idols/[id]/embeds/youtubeChannel.ts')
const xa = await import('../src/app/admin/idols/[id]/embeds/xAuthor.ts')

await check('網址解析：只認平台正式網域，統一格式；IG 要有帳號、X 轉成 x.com、YouTube 轉成 watch?v=', () => {
  const p = lib.parseEmbedUrl
  assert.deepEqual(p('instagram', 'https://www.instagram.com/twicetagram/p/DAbc123_-x/?img_index=1'), { platform: 'instagram', url: 'https://www.instagram.com/twicetagram/p/DAbc123_-x/', handle: 'twicetagram', kind: 'p', code: 'DAbc123_-x' })
  assert.equal(p('instagram', 'https://instagram.com/twicetagram/reel/CxYz12345').url, 'https://www.instagram.com/twicetagram/reel/CxYz12345/')
  assert.equal(p('instagram', 'https://www.instagram.com/p/DAbc123/'), null, '沒有帳號的 IG 網址不能確認官方帳號')
  assert.equal(p('instagram', 'https://www.instagram.com/explore/p/DAbc123/'), null)
  assert.equal(p('instagram', 'https://evil.com/twicetagram/p/DAbc123/'), null)
  assert.equal(p('instagram', 'http://www.instagram.com/twicetagram/p/DAbc123/'), null)
  assert.equal(p('youtube', 'https://youtu.be/dQw4w9WgXcQ?t=10').url, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ')
  assert.equal(p('youtube', 'https://m.youtube.com/watch?v=dQw4w9WgXcQ&list=x').url, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ')
  assert.equal(p('youtube', 'https://www.youtube.com/shorts/dQw4w9WgXcQ').url, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ')
  assert.equal(p('youtube', 'https://www.youtube.com/watch?v=short'), null)
  assert.equal(p('youtube', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'), null)
  assert.equal(p('youtube', 'https://user:pw@www.youtube.com/watch?v=dQw4w9WgXcQ'), null)
  assert.equal(p('x', 'https://twitter.com/JYPETWICE/status/1234567890123').url, 'https://x.com/JYPETWICE/status/1234567890123')
  assert.equal(p('x', 'https://x.com/JYPETWICE/status/1234567890123/photo/1').url, 'https://x.com/JYPETWICE/status/1234567890123')
  assert.equal(p('x', 'https://x.com/i/status/1234567890123'), null)
  assert.equal(p('x', 'https://x.com/JYPETWICE/status/abc'), null)
  assert.equal(p('x', 'https://x.com:8443/JYPETWICE/status/1234567890123'), null)
  assert.equal(p('x', 123), null)
  for (const platform of lib.EMBED_PLATFORMS) {
    for (const url of ['https://www.instagram.com/twicetagram/p/DAbc123/', 'https://youtu.be/dQw4w9WgXcQ', 'https://x.com/JYPETWICE/status/1234567890123']) {
      const parsed = p(platform, url)
      if (parsed) assert.match(parsed.url, lib.EMBED_URL_PATTERNS[platform], '統一格式要符合 078 CHECK')
    }
  }
})

await check('官方帳號：IG／X 帳號不分大小寫要等於 074 欄位；沒填就不收；YouTube 要有官方頻道', () => {
  const accounts = { instagramUrl: 'https://www.instagram.com/twicetagram/', xUrl: 'https://x.com/JYPETWICE', youtubeUrl: 'https://www.youtube.com/c/twice' }
  const ok = (platform, url, acc = accounts) => lib.isFromOfficialAccount(lib.parseEmbedUrl(platform, url), acc)
  assert.equal(ok('instagram', 'https://www.instagram.com/TwiceTagram/p/DAbc123/'), true)
  assert.equal(ok('instagram', 'https://www.instagram.com/fan_account/p/DAbc123/'), false)
  assert.equal(ok('x', 'https://twitter.com/jypetwice/status/1234567890123'), true)
  assert.equal(ok('x', 'https://x.com/someone/status/1234567890123'), false)
  assert.equal(ok('youtube', 'https://youtu.be/dQw4w9WgXcQ'), true)
  assert.equal(ok('instagram', 'https://www.instagram.com/twicetagram/p/DAbc123/', {}), false)
  assert.equal(ok('x', 'https://x.com/JYPETWICE/status/1234567890123', { xUrl: null }), false)
  assert.equal(ok('youtube', 'https://youtu.be/dQw4w9WgXcQ', { youtubeUrl: '  ' }), false)
  assert.equal(lib.officialHandle('instagram', 'https://www.instagram.com/p/'), null)
})

await check('YouTube 頻道代號：@帳號、c/、user/、channel/UC 各自加前綴（不同名稱空間不混比），名稱小寫', () => {
  assert.equal(lib.youtubeChannelKey('https://www.youtube.com/@TWICE'), 'handle:twice')
  assert.equal(lib.youtubeChannelKey('https://www.youtube.com/c/twice'), 'c:twice')
  assert.equal(lib.youtubeChannelKey('https://www.youtube.com/user/JYPEntertainment/'), 'user:jypentertainment')
  assert.notEqual(lib.youtubeChannelKey('https://www.youtube.com/c/twice'), lib.youtubeChannelKey('https://www.youtube.com/@twice'))
  assert.equal(lib.youtubeChannelKey('https://www.youtube.com/channel/UCOmHUn--16B90oW2L6FRR3A'), 'channel:UCOmHUn--16B90oW2L6FRR3A')
  assert.equal(lib.youtubeChannelKey('https://evil.com/@TWICE'), null)
})

await check('後台輸入檢查：平台、網址、順序、上架', () => {
  const r = lib.normalizeIdolEmbedInput({ platform: 'x', postUrl: ' https://twitter.com/JYPETWICE/status/1234567890123 ', sortOrder: '3', isActive: false })
  assert.deepEqual(r.value, { platform: 'x', post_url: 'https://x.com/JYPETWICE/status/1234567890123', sort_order: 3, is_active: false })
  const bad = (input) => assert.ok('error' in lib.normalizeIdolEmbedInput(input), JSON.stringify(input))
  bad({ platform: 'tiktok', postUrl: 'https://www.tiktok.com/@a/video/1' })
  bad({ platform: 'instagram', postUrl: 'https://www.instagram.com/p/DAbc123/' })
  bad({ platform: 'youtube', postUrl: 'https://youtu.be/dQw4w9WgXcQ', sortOrder: '1000' })
  bad({ platform: 'youtube', postUrl: 'https://youtu.be/dQw4w9WgXcQ', sortOrder: '-1' })
  bad({ platform: 'youtube', postUrl: 'https://youtu.be/dQw4w9WgXcQ', isActive: 'yes' })
  bad(null)
  bad([])
})

await check('前台挑選與嵌入資訊：只留官方帳號、最多 12 則、YouTube 用 youtube-nocookie、IG 嵌入網址不帶帳號', () => {
  const accounts = { instagramUrl: 'https://www.instagram.com/twicetagram/', xUrl: 'https://x.com/JYPETWICE', youtubeUrl: 'https://www.youtube.com/@TWICE' }
  const rows = [
    { id: 'a', platform: 'x', post_url: 'https://x.com/JYPETWICE/status/1234567890123', sort_order: 2 },
    { id: 'b', platform: 'instagram', post_url: 'https://www.instagram.com/fan/p/DAbc123/', sort_order: 1 },
    { id: 'c', platform: 'youtube', post_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', sort_order: 1 },
    { id: 'd', platform: 'youtube', post_url: 'https://youtu.be/dQw4w9WgXcQ', sort_order: 0 },
    { id: 'e', platform: 'tiktok', post_url: 'https://x', sort_order: 0 },
  ]
  const embeds = lib.selectOfficialEmbeds(rows.map(lib.rowToIdolEmbed).filter(Boolean), accounts)
  assert.deepEqual(embeds.map((e) => e.id), ['c', 'a'])
  const many = Array.from({ length: 20 }, (_, i) => ({ id: String(i), platform: 'x', postUrl: `https://x.com/JYPETWICE/status/1234567890${100 + i}`, sortOrder: i }))
  assert.equal(lib.selectOfficialEmbeds(many, accounts).length, lib.EMBEDS_PAGE_LIMIT)
  assert.equal(lib.EMBEDS_PAGE_LIMIT, 12)
  assert.equal(lib.embedTarget(embeds[0]).src, 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&rel=0')
  assert.equal(lib.embedTarget({ id: 'z', platform: 'instagram', postUrl: 'https://www.instagram.com/twicetagram/reel/CxYz12345/', sortOrder: 0 }).src, 'https://www.instagram.com/reel/CxYz12345/embed/captioned/')
  assert.equal(lib.embedTarget(embeds[1]).src, 'https://platform.twitter.com/embed/Tweet.html?id=1234567890123&dnt=true&theme=dark')
})

await check('078 未貼判斷：42P01／PGRST205／PGRST200 算；權限錯誤不算', () => {
  for (const code of ['42P01', 'PGRST205', 'PGRST200']) assert.equal(lib.isMissingEmbedsTableError({ code }), true)
  assert.equal(lib.isMissingEmbedsTableError({ code: '42501' }), false)
  assert.equal(lib.isMissingEmbedsTableError(null), false)
})

await check('前台讀取：anon、只讀這位藝人的上架貼文、不讀 added_by；回傳格式正確的貼文', async () => {
  response = () => [200, [
    { id: 'm1', platform: 'x', post_url: 'https://x.com/JYPETWICE/status/1234567890123', sort_order: 1, idols: { slug: 'twice' } },
    { id: 'm2', platform: 'x', post_url: 'javascript:alert(1)', sort_order: 0, idols: { slug: 'twice' } },
  ]]
  requests.length = 0
  const embeds = await fetcher.getIdolEmbedsForPage('twice')
  assert.deepEqual(embeds.map((e) => e.id), ['m1'])
  const url = requests.at(-1)
  assert.equal(url.searchParams.get('idols.slug'), 'eq.twice')
  assert.equal(url.searchParams.get('is_active'), 'eq.true')
  assert.equal(url.searchParams.get('limit'), String(fetcher.EMBEDS_FETCH_LIMIT))
  assert.match(url.searchParams.get('select'), /idols!inner\(slug\)/)
  assert.doesNotMatch(url.searchParams.get('select'), /added_by|\*/)
})

await check('078 未貼回空陣列不記警告；其他錯誤只記代碼；卡住 3 秒逾時', async () => {
  response = () => [404, { code: 'PGRST205', message: "Could not find the table 'public.idol_media_embeds' in the schema cache", details: null, hint: null }]
  warnings.length = 0
  assert.deepEqual(await fetcher.getIdolEmbedsForPage('twice'), [])
  assert.equal(warnings.length, 0)
  response = () => [500, { code: 'XX000', message: 'boom', details: null, hint: null }]
  assert.deepEqual(await fetcher.getIdolEmbedsForPage('twice'), [])
  assert.equal(warnings.length, 1)
  assert.match(warnings[0], /XX000/)
  assert.doesNotMatch(warnings[0], /boom/)
  assert.equal(fetcher.EMBEDS_TIMEOUT_MS, 3000)
  response = () => ['hang']
  const keepAlive = setTimeout(() => {}, 10_000)
  const started = Date.now()
  try {
    assert.deepEqual(await fetcher.getIdolEmbedsForPage('twice'), [])
  } finally {
    clearTimeout(keepAlive)
  }
  const elapsed = Date.now() - started
  assert.ok(elapsed >= 2500 && elapsed < 6000, `逾時時間不對：${elapsed}ms`)
})

await check('YouTube 頻道確認：只呼叫官方 oEmbed、只讀 author_url；不允許嵌入／找不到／逾時都回錯誤', async () => {
  oembed = () => [200, { author_url: 'https://www.youtube.com/@TWICE', title: 't', thumbnail_url: 'https://i.ytimg.com/x.jpg' }]
  oembedRequests.length = 0
  assert.deepEqual(await yt.lookupYoutubeChannelKey('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), { key: 'handle:twice' })
  const call = oembedRequests.at(-1)
  assert.equal(call.url.origin + call.url.pathname, 'https://www.youtube.com/oembed')
  assert.equal(call.url.searchParams.get('url'), 'https://www.youtube.com/watch?v=dQw4w9WgXcQ')
  assert.equal(call.init.redirect, 'error')
  assert.doesNotMatch(JSON.stringify(call.init.headers ?? {}), /cookie|authorization/i)
  oembed = () => [401, {}]
  assert.ok('error' in (await yt.lookupYoutubeChannelKey('https://www.youtube.com/watch?v=dQw4w9WgXcQ')))
  oembed = () => [404, {}]
  assert.ok('error' in (await yt.lookupYoutubeChannelKey('https://www.youtube.com/watch?v=dQw4w9WgXcQ')))
  oembed = () => ['hang']
  const keepAlive = setTimeout(() => {}, 10_000)
  try {
    assert.ok('error' in (await yt.lookupYoutubeChannelKey('https://www.youtube.com/watch?v=dQw4w9WgXcQ')))
  } finally {
    clearTimeout(keepAlive)
  }
  assert.equal(yt.YOUTUBE_OEMBED_TIMEOUT_MS, 5000)
  const src = stripComments(read('src/app/admin/idols/[id]/embeds/youtubeChannel.ts'))
  assert.doesNotMatch(src, /thumbnail|title|html|insert|update|supabase/i, '不使用、不存 oEmbed 的其他內容')
})
await check('X 作者確認：只呼叫官方 oEmbed、只讀 author_url；網址帳號亂填也會回真正作者；找不到／逾時都回錯誤', async () => {
  xoembed = () => [200, { author_url: 'https://x.com/JYPETWICE', author_name: 'TWICE', html: '<blockquote>' }]
  xoembedRequests.length = 0
  assert.deepEqual(await xa.lookupXAuthorHandle('https://x.com/JYPETWICE/status/1234567890123'), { handle: 'jypetwice' })
  const call = xoembedRequests.at(-1)
  assert.equal(call.url.origin + call.url.pathname, 'https://publish.x.com/oembed')
  assert.equal(call.url.searchParams.get('url'), 'https://x.com/JYPETWICE/status/1234567890123')
  assert.equal(call.url.searchParams.get('omit_script'), '1')
  assert.equal(call.url.searchParams.get('dnt'), 'true')
  assert.equal(call.init.redirect, 'error')
  assert.doesNotMatch(JSON.stringify(call.init.headers ?? {}), /cookie|authorization/i)
  xoembed = () => [200, { author_url: 'https://twitter.com/someone_else' }]
  assert.deepEqual(await xa.lookupXAuthorHandle('https://x.com/JYPETWICE/status/1234567890123'), { handle: 'someone_else' })
  xoembed = () => [200, {}]
  assert.deepEqual(await xa.lookupXAuthorHandle('https://x.com/JYPETWICE/status/1234567890123'), { handle: null })
  xoembed = () => [404, {}]
  assert.ok('error' in (await xa.lookupXAuthorHandle('https://x.com/JYPETWICE/status/1234567890123')))
  xoembed = () => [403, {}]
  assert.ok('error' in (await xa.lookupXAuthorHandle('https://x.com/JYPETWICE/status/1234567890123')))
  xoembed = () => ['hang']
  const keepAlive = setTimeout(() => {}, 10_000)
  try {
    assert.ok('error' in (await xa.lookupXAuthorHandle('https://x.com/JYPETWICE/status/1234567890123')))
  } finally {
    clearTimeout(keepAlive)
  }
  assert.equal(xa.X_OEMBED_TIMEOUT_MS, 5000)
  const src = stripComments(read('src/app/admin/idols/[id]/embeds/xAuthor.ts'))
  assert.doesNotMatch(src, /thumbnail|title|html|insert|update|supabase|author_name/i, '不使用、不存 oEmbed 的其他內容')
})

await check('嵌入目標：三個平台都是平台自己網域的 iframe 網址；高度訊息只取數字並限制範圍', () => {
  const t = (platform, url) => lib.embedTarget({ id: 'e', platform, postUrl: lib.parseEmbedUrl(platform, url).url, sortOrder: 0 })
  assert.deepEqual(t('youtube', 'https://youtu.be/dQw4w9WgXcQ'), { platform: 'youtube', src: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&rel=0', origin: 'https://www.youtube-nocookie.com', openUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' })
  assert.deepEqual(t('instagram', 'https://www.instagram.com/twicetagram/reel/CxYz12345/'), { platform: 'instagram', src: 'https://www.instagram.com/reel/CxYz12345/embed/captioned/', origin: 'https://www.instagram.com', openUrl: 'https://www.instagram.com/twicetagram/reel/CxYz12345/' })
  assert.deepEqual(t('x', 'https://twitter.com/JYPETWICE/status/1234567890123'), { platform: 'x', src: 'https://platform.twitter.com/embed/Tweet.html?id=1234567890123&dnt=true&theme=dark', origin: 'https://platform.twitter.com', openUrl: 'https://x.com/JYPETWICE/status/1234567890123' })
  const h = lib.readEmbedHeight
  assert.equal(h('instagram', '{"type":"MEASURE","details":{"height":753}}'), 753)
  assert.equal(h('instagram', { type: 'MEASURE', details: { height: 99999 } }), lib.EMBED_HEIGHT_MAX)
  assert.equal(h('instagram', { type: 'MEASURE', details: { height: 3 } }), lib.EMBED_HEIGHT_MIN)
  assert.equal(h('instagram', { type: 'LOADING', details: {} }), null)
  assert.equal(h('instagram', { type: 'MEASURE', details: { height: '500' } }), null)
  assert.equal(h('instagram', 'not json'), null)
  assert.equal(h('x', { 'twttr.embed': { method: 'twttr.private.resize', params: [{ height: 612.4, width: 550 }] } }), 612)
  assert.equal(h('x', JSON.stringify({ 'twttr.embed': { method: 'twttr.private.resize', params: [{ height: 400 }] } })), 400)
  assert.equal(h('x', { 'twttr.embed': { method: 'twttr.private.initialized', params: [{}] } }), null)
  assert.equal(h('x', { 'twttr.embed': { method: 'twttr.private.resize', params: [{ height: Infinity }] } }), null)
  assert.equal(h('x', { type: 'MEASURE', details: { height: 500 } }), null, '平台格式不能混用')
  assert.equal(h('youtube', { type: 'MEASURE', details: { height: 500 } }), null)
  assert.equal(h('instagram', 'x'.repeat(30_000)), null)
})
console.warn = originalWarn

const sql = read('supabase/migrations/078_idol_media_embeds.sql')
const body = sql.replace(/^--.*$/gm, '')

await check('078：欄位只有網址與管理欄位、沒有任何圖片／縮圖／平台回傳內容欄位、不動 idols', () => {
  const table = body.slice(body.indexOf('CREATE TABLE IF NOT EXISTS public.idol_media_embeds'), body.indexOf('COMMENT ON TABLE'))
  const columns = [...table.matchAll(/^\s{2}([a-z_]+)\s+(uuid|text|smallint|boolean|timestamptz)\b/gm)].map((m) => m[1])
  assert.deepEqual(columns, ['id', 'idol_id', 'platform', 'post_url', 'sort_order', 'is_active', 'added_by', 'created_at', 'updated_at'])
  const noComment = body.replace(/COMMENT ON TABLE[\s\S]*?';/, '')
  assert.doesNotMatch(noComment, /image|thumbnail|photo|caption|html|oembed|title/i)
  assert.doesNotMatch(body, /ALTER TABLE public\.idols\b|UPDATE public\.idols|INSERT INTO|DELETE FROM|DROP TABLE/i)
  assert.match(body, /idol_id\s+uuid\s+NOT NULL REFERENCES public\.idols \(id\) ON DELETE CASCADE/)
  assert.match(body, /added_by\s+uuid\s+DEFAULT auth\.uid\(\) REFERENCES auth\.users \(id\) ON DELETE SET NULL/)
  assert.match(body, /CONSTRAINT idol_media_embeds_idol_post_key UNIQUE \(idol_id, post_url\)/)
})

await check('078：CHECK 和程式規則一致', () => {
  const sqlPattern = (platform) => body.match(new RegExp(`platform = '${platform}' AND post_url ~ '([^']+)'`))[1]
  for (const platform of lib.EMBED_PLATFORMS) {
    assert.equal(sqlPattern(platform), lib.EMBED_URL_PATTERNS[platform].source.replace(/\\\//g, '/'), platform)
  }
  assert.match(body, new RegExp(`char_length\\(post_url\\) <= ${lib.EMBED_URL_MAX}`))
  assert.match(body, new RegExp(`sort_order BETWEEN 0 AND ${lib.EMBED_SORT_MAX}`))
  assert.match(body, /platform IN \('instagram', 'youtube', 'x'\)/)
})

await check('078：觸發器用 074 官方帳號把關、SECURITY INVOKER、search_path 空、不開放 EXECUTE', () => {
  const fn = body.slice(body.indexOf('CREATE OR REPLACE FUNCTION public.idol_media_embeds_check_official_account()'), body.indexOf('ALTER FUNCTION'))
  assert.match(fn, /SECURITY INVOKER/)
  assert.doesNotMatch(fn, /SECURITY DEFINER/)
  assert.match(fn, /SET search_path = ''/)
  assert.match(fn, /FROM public\.idols i\s+WHERE i\.id = NEW\.idol_id/)
  assert.match(fn, /v_instagram IS NULL/)
  assert.match(fn, /v_x IS NULL/)
  assert.match(fn, /v_youtube IS NULL/)
  assert.equal((fn.match(/ERRCODE = '23514'/g) ?? []).length, 4)
  assert.match(body, /ALTER FUNCTION public\.idol_media_embeds_check_official_account\(\) OWNER TO postgres;/)
  assert.match(body, /REVOKE ALL ON FUNCTION public\.idol_media_embeds_check_official_account\(\) FROM PUBLIC, anon, authenticated, service_role;/)
  assert.doesNotMatch(body, /GRANT EXECUTE/)
  assert.match(body, /BEFORE INSERT OR UPDATE OF idol_id, platform, post_url ON public\.idol_media_embeds/)
  // 觸發器裡的帳號抽取規則要和 074 CHECK 接受的官方帳號網址相容
  const social = read('src/lib/socialLinks.ts')
  assert.match(social, /instagram\\\.com\\\/\[A-Za-z0-9\._\]\{1,30\}/)
  assert.match(social, /\(x\|twitter\)\\\.com\\\/\[A-Za-z0-9_\]\{1,15\}/)
})

await check('078：RLS 開、公開只讀上架貼文且藝人上架、admin 才能寫、表權限只給需要的（不開放 added_by）', () => {
  assert.match(body, /ALTER TABLE public\.idol_media_embeds ENABLE ROW LEVEL SECURITY;/)
  const pub = body.slice(body.indexOf('CREATE POLICY "idol_media_embeds: public read active"'), body.indexOf('DROP POLICY IF EXISTS "idol_media_embeds: admin_users select"'))
  assert.match(pub, /FOR SELECT\s+TO anon, authenticated/)
  assert.match(pub, /is_active = true\s+AND EXISTS \(SELECT 1 FROM public\.idols i WHERE i\.id = idol_media_embeds\.idol_id AND i\.is_active = true\)/)
  const admin = 'EXISTS (SELECT 1 FROM public.admin_users a WHERE a.user_id = (SELECT auth.uid()) AND a.is_active = true)'
  for (const op of ['select', 'insert', 'update', 'delete']) {
    const start = body.indexOf(`CREATE POLICY "idol_media_embeds: admin_users ${op}"`)
    assert.ok(start > 0, `缺 admin ${op} policy`)
    const policy = body.slice(start, body.indexOf(';', start))
    assert.match(policy, new RegExp(`FOR ${op.toUpperCase()}\\s+TO authenticated`))
    assert.ok(policy.includes(admin), `${op} policy 要檢查 admin_users`)
  }
  assert.equal((body.match(/CREATE POLICY/g) ?? []).length, 5)
  assert.doesNotMatch(body, /FOR (INSERT|UPDATE|DELETE|ALL)\s+TO anon|FOR ALL/)
  assert.match(body, /REVOKE ALL ON TABLE public\.idol_media_embeds FROM PUBLIC, anon, authenticated, service_role;/)
  const grants = (body.match(/^GRANT[\s\S]*?;/gm) ?? []).map((g) => g.replace(/\s+/g, ' ').trim())
  assert.deepEqual(grants, [
    'GRANT SELECT (id, idol_id, platform, post_url, sort_order, is_active, created_at, updated_at) ON TABLE public.idol_media_embeds TO anon, authenticated;',
    'GRANT INSERT (idol_id, platform, post_url, sort_order, is_active) ON TABLE public.idol_media_embeds TO authenticated;',
    'GRANT UPDATE (sort_order, is_active) ON TABLE public.idol_media_embeds TO authenticated;',
    'GRANT DELETE ON TABLE public.idol_media_embeds TO authenticated;',
  ])
})

await check('點了才載入：伺服器元件與點擊前不輸出任何第三方腳本、iframe 或縮圖', () => {
  const section = stripComments(read('src/app/idols/[slug]/IdolOfficialEmbeds.tsx'))
  assert.doesNotMatch(section, /^['"]use client['"]/m)
  assert.doesNotMatch(section, /<iframe|<script|<img|<Image[\s/>]|next\/script|ytimg|instagram\.com\/embed|platform\.twitter|cdninstagram|backgroundImage/)
  assert.match(section, /if \(cards\.length === 0\) return null/)
  assert.match(section, /href="\/privacy"/)
  const card = stripComments(read('src/app/idols/[slug]/OfficialEmbedCard.tsx'))
  assert.match(card, /^'use client'/)
  assert.match(card, /useState<Status>\('idle'\)/)
  const idleStart = card.indexOf("if (status === 'idle' || !canLoad) {")
  const iframeAt = card.indexOf('<iframe')
  assert.ok(idleStart > 0 && iframeAt > idleStart, 'idle 畫面要在 iframe 之前 return')
  const idleBlock = card.slice(idleStart, card.indexOf('\n  }\n', idleStart))
  assert.doesNotMatch(idleBlock, /<iframe|<img|<script|src=/)
  assert.match(idleBlock, /onClick=\{\(\) => setStatus\('loading'\)\}/)
  // 本站頁面不插入任何第三方腳本：三個平台都用平台自己網域的 iframe（IG／X 加 sandbox，不能把本站頁面導走）
  assert.doesNotMatch(card, /<script|createElement\(|appendChild|widgets\.js|embed\.js|instgrm|twttr\.widgets|createTweet/)
  assert.equal((card.match(/https:\/\//g) ?? []).length, 0, '嵌入網址集中在 src/lib/idolEmbeds.ts')
  assert.equal((card.match(/<iframe/g) ?? []).length, 2)
  assert.equal((card.match(/src=\{target\.src\}/g) ?? []).length, 2)
  assert.match(card, /const FRAME_SANDBOX = 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox'/)
  assert.match(card, /sandbox=\{FRAME_SANDBOX\}/)
  assert.doesNotMatch(card, /allow-top-navigation|allow-downloads|allow-forms/)
  // 高度訊息：只收該平台網域、而且是這個 iframe 送來的；不會一直轉圈
  const handler = card.slice(card.indexOf('const onMessage'), card.indexOf("window.addEventListener('message'"))
  assert.match(handler, /if \(event\.origin !== origin\) return/)
  assert.match(handler, /event\.source !== frameRef\.current\.contentWindow\) return/)
  assert.match(handler, /readEmbedHeight\(platform, event\.data\)/)
  assert.match(card, /window\.removeEventListener\('message', onMessage\)/)
  assert.match(card, /EMBED_SLOW_MS = 10_000/)
  // X 嵌入可一鍵暫停：關掉時 X 卡片只有連結、沒有載入按鈕
  assert.match(read('src/lib/idolEmbeds.ts'), /export const X_INLINE_EMBED = (true|false)\n/)
  assert.match(card, /const canLoad = platform !== 'x' \|\| X_INLINE_EMBED/)
  assert.match(idleBlock, /\{canLoad && \(\s*<button/)
  assert.match(card, /referrerPolicy="strict-origin-when-cross-origin"/)
})

await check('全站其他地方沒有預先載入這些平台的腳本或連線（layout、head、preconnect）', () => {
  const files = execFileSync('git', ['ls-files', 'src'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter((f) => /\.(tsx?|mjs|js)$/.test(f))
  const offenders = files.filter((f) => {
    if (f === 'src/app/idols/[slug]/OfficialEmbedCard.tsx' || f === 'src/lib/idolEmbeds.ts' || f === 'src/lib/legal.ts') return false
    if (!existsSync(join(ROOT, f))) return false
    return /platform\.twitter\.com|instagram\.com\/embed|youtube-nocookie|youtube\.com\/embed|preconnect/.test(read(f))
  })
  assert.deepEqual(offenders, [])
})

await check('頁面接線：ISR 300、伺服器端只用 anon；網站目前沒有 CSP（不用放行嵌入網域）', () => {
  const page = read('src/app/idols/[slug]/page.tsx')
  assert.match(page, /import IdolOfficialEmbeds from '\.\/IdolOfficialEmbeds'/)
  assert.match(page, /<IdolOfficialEmbeds idol=\{idol\} \/>/)
  assert.match(page, /export const revalidate = 300/)
  const fetchSrc = read('src/app/idols/[slug]/embeds.ts')
  assert.match(fetchSrc, /getSupabaseClient\(\)/)
  assert.doesNotMatch(fetchSrc, /getSupabaseServerClient|cookies|service_role|SERVICE_ROLE/)
  // 若日後加了 CSP，要記得放行 www.youtube-nocookie.com、www.instagram.com、platform.twitter.com 等嵌入網域
  for (const f of ['next.config.mjs', 'vercel.json', 'src/middleware.ts', 'src/app/layout.tsx']) {
    assert.doesNotMatch(read(f), /Content-Security-Policy/i, `${f} 出現 CSP：請確認已放行嵌入網域後再更新這項檢查`)
  }
})

await check('後台：先驗 admin、官方帳號檢查在寫入前、只改順序／上架、更新／刪除限定同一位藝人並確認改到一列', () => {
  const action = read('src/app/admin/idols/[id]/embeds/embedsActions.ts')
  assert.match(action, /^'use server'/)
  const prep = action.slice(action.indexOf('async function prepare'), action.indexOf('function refresh'))
  assert.ok(prep.indexOf('getCurrentAdmin()') < prep.indexOf('getSupabaseServerClient()'), '先驗 admin')
  assert.match(prep, /if \(!isAdmin\) return \{ error/)
  const create = action.slice(action.indexOf('export async function createIdolEmbed'), action.indexOf('export async function updateIdolEmbed'))
  const insertAt = create.indexOf(".from('idol_media_embeds')")
  assert.ok(create.indexOf('isFromOfficialAccount(parsed, accounts)') < insertAt, '寫入前先比對官方帳號')
  assert.ok(create.indexOf('lookupYoutubeChannelKey(parsed.url)') < insertAt, 'YouTube 寫入前先確認頻道')
  assert.ok(create.indexOf('lookupXAuthorHandle(parsed.url)') > 0 && create.indexOf('lookupXAuthorHandle(parsed.url)') < insertAt, 'X 寫入前先確認作者')
  assert.match(create, /lookup\.handle === null \|\| lookup\.handle !== officialHandle\('x', accounts\.xUrl\)/)
  assert.match(create, /\.insert\(\{ idol_id: idolId, \.\.\.value \}\)/)
  const update = action.slice(action.indexOf('export async function updateIdolEmbed'), action.indexOf('export async function deleteIdolEmbed'))
  assert.match(update, /\.update\(\{ sort_order: [^}]+, is_active: input\.isActive \}\)/)
  for (const block of [update, action.slice(action.indexOf('export async function deleteIdolEmbed'))]) {
    assert.match(block, /\.eq\('id', embedId\)\s*\.eq\('idol_id', idolId\)\s*\.select\('id'\)/)
    assert.match(block, /if \(!data \|\| data\.length === 0\) return \{ error/)
  }
  const describe = action.slice(action.indexOf('function describeError'), action.indexOf('interface IdolAccounts'))
  assert.doesNotMatch(describe.split('\n').filter((l) => /return/.test(l)).join('\n'), /error\.message/)
  const page = read('src/app/admin/idols/[id]/embeds/page.tsx')
  assert.ok(page.indexOf('getCurrentAdmin()') < page.indexOf('loadEmbeds(idol.id)'), '頁面先驗 admin 再讀')
  const editor = stripComments(read('src/app/admin/idols/[id]/embeds/EmbedsEditor.tsx'))
  assert.doesNotMatch(editor, /<iframe|<script|<img|PLATFORM_SCRIPTS/, '後台不載入嵌入內容')
  assert.match(read('src/app/admin/idols/[id]/edit/page.tsx'), /href=\{`\/admin\/idols\/\$\{id\}\/embeds`\}/)
  for (const f of ['src/lib/idolEmbeds.ts', 'src/app/idols/[slug]/embeds.ts', 'src/app/admin/idols/[id]/embeds/embedsActions.ts', 'src/app/admin/idols/[id]/embeds/page.tsx']) {
    assert.doesNotMatch(stripComments(read(f)), /added_by|migrations\//, f)
  }
})

await check('隱私權政策：說明用平台自己網域的嵌入框、讀不到本站登入狀態、只送網域、由管理員挑選', () => {
  const legal = read('src/lib/legal.ts')
  for (const text of ['平台自己網域的嵌入框（iframe）', '讀不到你在本網站的登入狀態', '只送出網域，不送完整頁面網址', '由本網站管理員從藝人的官方帳號挑選']) {
    assert.ok(legal.includes(text), text)
  }
  assert.ok(!legal.includes('平台官方的嵌入程式'), '舊說法要拿掉')
})

await check('migration 編號：078 只有這一支', () => {
  assert.deepEqual(readdirSync(join(ROOT, 'supabase/migrations')).filter((n) => /^078_/.test(n)), ['078_idol_media_embeds.sql'])
})

console.log(failed ? `\n${failed} 項失敗` : '\n全部通過')
process.exit(failed ? 1 : 0)
