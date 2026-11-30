// 已登入收藏／追蹤的 Supabase 讀取查詢必須有 .catch，避免變成未捕捉的 rejection。
// 執行：node scripts/check-appstate-query-catch.mjs
// 只讀程式；不連網、不連資料庫、不讀 .env。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const src = readFileSync(new URL('../src/lib/appState.tsx', import.meta.url), 'utf8')

function extractFunction(name) {
  const start = src.indexOf(`function ${name}(`)
  assert.ok(start >= 0, `找不到 function ${name}`)
  const braceStart = src.indexOf('{', start)
  assert.ok(braceStart >= 0, `${name} 找不到函式本體`)
  let depth = 0
  for (let i = braceStart; i < src.length; i++) {
    const ch = src[i]
    if (ch === '{') depth++
    else if (ch === '}') {
      depth--
      if (depth === 0) return src.slice(start, i + 1)
    }
  }
  assert.fail(`${name} 括號沒有對上`)
}

function assertHasCatchAfter(block, needle, label) {
  const idx = block.indexOf(needle)
  assert.ok(idx >= 0, `${label} 找不到查詢起點：${needle}`)
  // 從查詢起點往後看，下一個頂層 .then 後面必須接 .catch
  const after = block.slice(idx)
  const thenMatch = after.match(/\.then\s*\(/)
  assert.ok(thenMatch, `${label} 必須有 .then`)
  const thenIdx = thenMatch.index
  // 用括號深度找出 .then(...) 結束位置
  let depth = 0
  let started = false
  let thenEnd = -1
  for (let i = thenIdx; i < after.length; i++) {
    const ch = after[i]
    if (ch === '(') {
      depth++
      started = true
    } else if (ch === ')') {
      depth--
      if (started && depth === 0) {
        thenEnd = i + 1
        break
      }
    }
  }
  assert.ok(thenEnd > 0, `${label} 找不到 .then(...) 結尾`)
  const rest = after.slice(thenEnd)
  assert.match(rest, /^\s*\.catch\s*\(/, `${label} 的 .then 後面必須緊接 .catch，避免未捕捉的 rejection`)
}

const favorites = extractFunction('useFavorites')
assert.match(
  favorites,
  /Promise\.resolve\([\s\S]*?\.from\('saved_events'\)/,
  'useFavorites 要用 Promise.resolve 包住 Supabase 查詢（它是 PromiseLike，本身沒有 .catch）',
)
assertHasCatchAfter(favorites, ".from('saved_events')", 'useFavorites saved_events')
assert.match(
  favorites,
  /\.catch\(\(err(?:: unknown)?\) => \{[\s\S]*?console\.error\('Failed to load saved_events:', err\)/,
  'useFavorites 的 .catch 要用既有 console.error 記錄失敗',
)
assert.match(
  favorites,
  /\.catch\(\(err(?:: unknown)?\) => \{[\s\S]*?setIsCloudLoading\(false\)/,
  'useFavorites 查詢被拒絕時要結束載入狀態，避免畫面卡在載入中',
)
// 拒絕時不要把已載入的收藏清成空陣列（.then 裡的 RLS error 路徑仍可 setCloudIds([])）
const favCatch = favorites.slice(favorites.lastIndexOf('.catch('))
assert.doesNotMatch(
  favCatch,
  /setCloudIds\(\[\]\)/,
  'useFavorites 的 .catch 應保留現有收藏，不要清成空的',
)
console.log('PASS useFavorites 載入 saved_events 失敗時有 .catch，會記錄並結束載入、保留現有收藏')

const following = extractFunction('useFollowing')
assertHasCatchAfter(following, 'Promise.all([', 'useFollowing Promise.all')
assert.match(
  following,
  /\.catch\(\(err(?:: unknown)?\) => \{[\s\S]*?console\.error\('Failed to load idols \/ user_follows:', err\)/,
  'useFollowing 的 .catch 要用 console.error 記錄失敗',
)
assert.match(
  following,
  /\.catch\(\(err(?:: unknown)?\) => \{[\s\S]*?setIsCloudLoading\(false\)/,
  'useFollowing 查詢被拒絕時要結束載入狀態，避免畫面卡在載入中',
)
const folCatch = following.slice(following.lastIndexOf('.catch('))
assert.doesNotMatch(
  folCatch,
  /setCloudSlugs\(\[\]\)/,
  'useFollowing 的 .catch 應保留現有追蹤清單，不要清成空的',
)
assert.doesNotMatch(
  folCatch,
  /setSlugToUuid\(\{\}\)/,
  'useFollowing 的 .catch 應保留現有 slug 對照，不要清成空的',
)
console.log('PASS useFollowing 載入 idols／user_follows 失敗時有 .catch，會記錄並結束載入、保留現有追蹤')

console.log('OK appState 收藏／追蹤查詢 .catch 檢查全部通過')
