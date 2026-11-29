/**
 * Must #7 錯誤監控：送出前的去識別化。
 *
 * 不 import 任何 Sentry 套件（純函式），方便 scripts/check-must7-error-monitoring.mjs
 * 直接測試。型別刻意寫成寬鬆的結構，以免綁死 SDK 版本。
 */

// 排除 logo@2x.png、icon@1.5x.webp 這類圖檔倍率寫法；163.com 這類數字開頭網域照樣遮
const EMAIL_RE = /[A-Za-z0-9._%+-]+@(?!\d+(?:\.\d+)?x\.)[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g
// JWT（Supabase access token、anon / service key 都是這個格式）
const JWT_RE = /eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g
// Authorization: Bearer xxx
const BEARER_RE = /(bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi
// 常見金鑰前綴（Stripe/SendGrid/Anthropic/Sentry/GitHub/Supabase 新式 key 等）
// sk/pk/rk 只認 sk-ant-、sk_live_、sk_test_、sk-proj- 這類形式，避免吃掉場館 slug（例如 …-sk-olympic-…）
const PREFIXED_KEY_RE =
  /\b(?:sk-ant-|sk-proj-|(?:sk|pk|rk)_(?:live|test)_|sb_secret_|sb_publishable_|sntrys_|sntryu_|ghp_|gho_|github_pat_|xox[abpr]-)[A-Za-z0-9_-]{12,}/g
const SENDGRID_RE = /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/g
// URL query 裡的敏感參數（token=、code=、key=…）
const SENSITIVE_QUERY_RE =
  /([?&#](?:access_token|refresh_token|id_token|provider_token|provider_refresh_token|token_hash|token|code|key|apikey|api_key|secret|password|email|signature|sig)=)[^&#\s]*/gi
// 個人行事曆訂閱網址 /api/ics/me/<token>：token 本身就是憑證
const ICS_TOKEN_PATH_RE = /(\/api\/ics\/me\/)[^/?#\s]+/g

const SENSITIVE_KEY_RE =
  /^(?:authorization|cookie|set-cookie|x-supabase-auth|apikey|x-api-key|x-forwarded-for|x-real-ip|password|passwd|secret|token|access_token|refresh_token|id_token|provider_token|provider_refresh_token|token_hash|api_key|email|ip_address)$/i

export const REDACTED = '[已遮蔽]'
// 先截斷再跑正規表示式，避免超長字串讓遮蔽本身變慢
export const MAX_STRING_LENGTH = 8000
const MAX_DEPTH = 6
const MAX_NODES = 500

export function scrubString(input: string): string {
  // 截斷時順便丟掉最後一段連續非空白字元，避免切在 JWT 等憑證中間而漏遮
  const text =
    input.length > MAX_STRING_LENGTH
      ? `${input.slice(0, MAX_STRING_LENGTH).replace(/\S+$/, '')}…[已截斷]`
      : input
  return text
    .replace(ICS_TOKEN_PATH_RE, `$1${REDACTED}`)
    .replace(JWT_RE, REDACTED)
    .replace(SENDGRID_RE, REDACTED)
    .replace(PREFIXED_KEY_RE, REDACTED)
    .replace(BEARER_RE, `$1${REDACTED}`)
    .replace(SENSITIVE_QUERY_RE, `$1${REDACTED}`)
    .replace(EMAIL_RE, REDACTED)
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object') return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

/**
 * 走訪任意值：字串遮蔽、敏感鍵整個換掉。
 * 只遞迴純物件與陣列；Error 只留 name/message；其他類別實例（DOM 節點、client 物件…）
 * 換成短字串。有深度、總節點上限與循環偵測，超過一律回傳佔位字，不原樣放行。
 */
export function scrubValue(value: unknown): unknown {
  const seen = new WeakSet<object>()
  let nodes = 0
  const walk = (v: unknown, depth: number): unknown => {
    if (typeof v === 'string') return ++nodes > MAX_NODES ? '[已省略]' : scrubString(v)
    if (v === null || typeof v !== 'object') {
      return typeof v === 'function' || typeof v === 'symbol' ? `[${typeof v}]` : v
    }
    if (depth > MAX_DEPTH || ++nodes > MAX_NODES) return '[已省略]'
    if (seen.has(v)) return '[循環參照]'
    seen.add(v)
    if (v instanceof Error) return { name: v.name, message: scrubString(v.message) }
    if (Array.isArray(v)) return v.map((item) => walk(item, depth + 1))
    if (!isPlainObject(v)) return `[${(v as object).constructor?.name ?? 'Object'}]`
    const out: Record<string, unknown> = {}
    for (const [k, item] of Object.entries(v)) {
      out[k] = SENSITIVE_KEY_RE.test(k) ? REDACTED : walk(item, depth + 1)
    }
    return out
  }
  try {
    return walk(value, 0)
  } catch {
    // getter／Proxy 丟錯時不讓遮蔽本身失敗，也不原樣放行
    return '[無法遮蔽]'
  }
}

type LooseEvent = {
  message?: string
  transaction?: string
  user?: Record<string, unknown>
  request?: {
    url?: string
    query_string?: unknown
    cookies?: unknown
    headers?: Record<string, unknown>
    data?: unknown
  }
  exception?: {
    values?: Array<{ value?: string; stacktrace?: { frames?: Array<{ vars?: unknown }> } }>
  }
  breadcrumbs?: Array<{ message?: string; data?: unknown }>
  extra?: unknown
  contexts?: unknown
  tags?: unknown
}

/**
 * 給 Sentry `beforeSend` 用：
 * - 不送 cookie、request body、Authorization 等標頭
 * - 只保留 user.id（不送 email、IP、username）
 * - 錯誤訊息、URL、麵包屑裡的 email / token / 金鑰一律遮蔽
 */
export function scrubEvent<T>(event: T): T {
  const e = event as unknown as LooseEvent
  if (!e || typeof e !== 'object') return event

  if (typeof e.message === 'string') e.message = scrubString(e.message)
  // 伺服器端交易名稱可能是「GET /api/ics/me/<token>」這種原始路徑
  if (typeof e.transaction === 'string') e.transaction = scrubString(e.transaction)

  if (e.user) {
    const id = e.user.id
    e.user = id === undefined ? {} : { id }
  }

  if (e.request) {
    delete e.request.cookies
    delete e.request.data
    if (typeof e.request.url === 'string') e.request.url = scrubString(e.request.url)
    if (e.request.query_string !== undefined) {
      e.request.query_string =
        typeof e.request.query_string === 'string'
          ? scrubString(`?${e.request.query_string}`).slice(1)
          : scrubValue(e.request.query_string)
    }
    if (e.request.headers) {
      e.request.headers = scrubValue(e.request.headers) as Record<string, unknown>
    }
  }

  for (const ex of e.exception?.values ?? []) {
    if (typeof ex.value === 'string') ex.value = scrubString(ex.value)
    // 不送堆疊上的區域變數
    for (const frame of ex.stacktrace?.frames ?? []) delete frame.vars
  }

  if (Array.isArray(e.breadcrumbs)) {
    for (const b of e.breadcrumbs) {
      if (typeof b.message === 'string') b.message = scrubString(b.message)
      if (b.data !== undefined) b.data = scrubValue(b.data)
    }
  }

  if (e.extra !== undefined) e.extra = scrubValue(e.extra)
  if (e.contexts !== undefined) e.contexts = scrubValue(e.contexts)
  if (e.tags !== undefined) e.tags = scrubValue(e.tags)

  return event
}

export function scrubBreadcrumb<T>(breadcrumb: T): T {
  const b = breadcrumb as unknown as { message?: string; data?: unknown }
  if (!b || typeof b !== 'object') return breadcrumb
  if (typeof b.message === 'string') b.message = scrubString(b.message)
  if (b.data !== undefined) b.data = scrubValue(b.data)
  return breadcrumb
}
