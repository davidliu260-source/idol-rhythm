/**
 * 藝人頁「官方動態」照片牆（藝人主頁豐富化 PR 6，migration 078）。
 * 只存官方貼文網址；圖由平台自己顯示，而且使用者點了才載入（點之前不載入任何第三方腳本、iframe 或縮圖）。
 * 網址格式和 078 的 CHECK 一致（scripts/check-idol-official-embeds.mjs 會核對兩邊）。
 * 官方帳號：IG／X 網址裡的帳號必須等於 074 填的官方帳號；YouTube 影片網址看不出頻道，
 * 後台存檔時另外向 YouTube 官方 oEmbed 確認頻道（src/app/admin/idols/[id]/embeds/youtubeChannel.ts）。
 */

export type EmbedPlatform = 'instagram' | 'youtube' | 'x'

export const EMBED_PLATFORMS: readonly EmbedPlatform[] = ['instagram', 'youtube', 'x'] as const

export const EMBED_PLATFORM_LABEL: Record<EmbedPlatform, string> = {
  instagram: 'Instagram',
  youtube: 'YouTube',
  x: 'X',
}

export const EMBED_URL_MAX = 200
export const EMBED_SORT_MAX = 999
/** 藝人頁最多顯示幾則。 */
export const EMBEDS_PAGE_LIMIT = 12

/** 存進資料庫的統一格式（和 078 CHECK 一字不差）。 */
export const EMBED_URL_PATTERNS: Record<EmbedPlatform, RegExp> = {
  instagram: /^https:\/\/www\.instagram\.com\/[A-Za-z0-9._]{1,30}\/(p|reel)\/[A-Za-z0-9_-]{5,40}\/$/,
  youtube: /^https:\/\/www\.youtube\.com\/watch\?v=[A-Za-z0-9_-]{11}$/,
  x: /^https:\/\/x\.com\/[A-Za-z0-9_]{1,15}\/status\/[0-9]{5,25}$/,
}

/** IG／X 的系統路徑不是帳號。 */
const RESERVED_HANDLES: Record<'instagram' | 'x', ReadonlySet<string>> = {
  instagram: new Set(['p', 'reel', 'reels', 'explore', 'stories', 'accounts', 'tv', 'direct', 'about', 'developer', 'legal']),
  x: new Set(['home', 'search', 'explore', 'i', 'intent', 'settings', 'share', 'hashtag', 'messages', 'notifications', 'login', 'signup', 'tos', 'privacy']),
}

export interface IdolEmbed {
  id: string
  platform: EmbedPlatform
  postUrl: string
  sortOrder: number
}

export interface IdolEmbedRow {
  id?: unknown
  platform?: unknown
  post_url?: unknown
  sort_order?: unknown
}

export type ParsedEmbedUrl =
  | { platform: 'instagram'; url: string; handle: string; kind: 'p' | 'reel'; code: string }
  | { platform: 'youtube'; url: string; videoId: string }
  | { platform: 'x'; url: string; handle: string; statusId: string }

function parseUrl(input: string): URL | null {
  try {
    const url = new URL(input)
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null
    return url
  } catch {
    return null
  }
}

/**
 * 後台貼的網址 → 統一格式。只認平台正式網域；不合格回 null（不猜、不改帳號）。
 * - IG：https://www.instagram.com/{帳號}/p/{代碼}/（或 /reel/）。只有 /p/{代碼} 沒帳號的網址不收，因為無法確認是不是官方帳號。
 * - YouTube：watch?v=、youtu.be/、shorts/ 都轉成 https://www.youtube.com/watch?v={ID}。
 * - X：x.com 或 twitter.com 的 /{帳號}/status/{ID}，轉成 https://x.com/{帳號}/status/{ID}。
 */
export function parseEmbedUrl(platform: EmbedPlatform, input: unknown): ParsedEmbedUrl | null {
  if (typeof input !== 'string') return null
  const trimmed = input.trim()
  if (!trimmed || trimmed.length > 500) return null
  const url = parseUrl(trimmed)
  if (!url) return null
  const host = url.hostname.toLowerCase()
  const parts = url.pathname.split('/').filter(Boolean)

  if (platform === 'instagram') {
    if (host !== 'instagram.com' && host !== 'www.instagram.com') return null
    if (parts.length !== 3) return null
    const [handle, kind, code] = parts
    if (kind !== 'p' && kind !== 'reel') return null
    if (!/^[A-Za-z0-9._]{1,30}$/.test(handle) || RESERVED_HANDLES.instagram.has(handle.toLowerCase())) return null
    if (!/^[A-Za-z0-9_-]{5,40}$/.test(code)) return null
    const normalized = `https://www.instagram.com/${handle}/${kind}/${code}/`
    return EMBED_URL_PATTERNS.instagram.test(normalized) ? { platform, url: normalized, handle, kind, code } : null
  }

  if (platform === 'youtube') {
    let videoId: string | null = null
    if (host === 'youtu.be') {
      if (parts.length === 1) videoId = parts[0]
    } else if (host === 'youtube.com' || host === 'www.youtube.com' || host === 'm.youtube.com') {
      if (parts.length === 1 && parts[0] === 'watch') videoId = url.searchParams.get('v')
      else if (parts.length === 2 && (parts[0] === 'shorts' || parts[0] === 'live')) videoId = parts[1]
    }
    if (!videoId || !/^[A-Za-z0-9_-]{11}$/.test(videoId)) return null
    const normalized = `https://www.youtube.com/watch?v=${videoId}`
    return { platform, url: normalized, videoId }
  }

  if (host !== 'x.com' && host !== 'www.x.com' && host !== 'twitter.com' && host !== 'www.twitter.com' && host !== 'mobile.twitter.com') return null
  if (parts.length < 3 || parts[1] !== 'status') return null
  // 允許後面接 /photo/1 這類尾巴，但只取帳號與 ID
  if (parts.length > 3 && !(parts.length === 5 && (parts[3] === 'photo' || parts[3] === 'video') && /^[1-4]$/.test(parts[4]))) return null
  const [handle, , statusId] = parts
  if (!/^[A-Za-z0-9_]{1,15}$/.test(handle) || RESERVED_HANDLES.x.has(handle.toLowerCase())) return null
  if (!/^[0-9]{5,25}$/.test(statusId)) return null
  return { platform: 'x', url: `https://x.com/${handle}/status/${statusId}`, handle, statusId }
}

/** 074 的官方帳號網址 → 帳號（小寫）。格式不對回 null。 */
export function officialHandle(platform: 'instagram' | 'x', accountUrl: string | null | undefined): string | null {
  if (typeof accountUrl !== 'string') return null
  const match =
    platform === 'instagram'
      ? accountUrl.trim().match(/^https:\/\/(?:www\.)?instagram\.com\/([A-Za-z0-9._]{1,30})\/?$/)
      : accountUrl.trim().match(/^https:\/\/(?:www\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})\/?$/)
  if (!match) return null
  const handle = match[1].toLowerCase()
  return RESERVED_HANDLES[platform].has(handle) ? null : handle
}

export interface OfficialAccounts {
  instagramUrl?: string | null
  youtubeUrl?: string | null
  xUrl?: string | null
}

/**
 * 這則貼文是不是該藝人 074 官方帳號名下的？（和 078 觸發器同一套規則；前台顯示前、後台存檔前都檢查。）
 * YouTube 只能確認「有填官方頻道」；頻道是否相符由後台存檔時用 oEmbed 確認。
 */
export function isFromOfficialAccount(parsed: ParsedEmbedUrl, accounts: OfficialAccounts): boolean {
  if (parsed.platform === 'instagram') {
    const official = officialHandle('instagram', accounts.instagramUrl)
    return official !== null && official === parsed.handle.toLowerCase()
  }
  if (parsed.platform === 'x') {
    const official = officialHandle('x', accounts.xUrl)
    return official !== null && official === parsed.handle.toLowerCase()
  }
  return typeof accounts.youtubeUrl === 'string' && accounts.youtubeUrl.trim() !== ''
}

/**
 * YouTube 頻道比對用的代號：074 的頻道網址和 oEmbed 回的 author_url 都轉成「類型:小寫名稱」再比。
 * @帳號、c/名稱、user/名稱、channel/UC… 是不同的名稱空間（同名不代表同一個頻道），所以各自加前綴，不混在一起比。
 * oEmbed 的 author_url 通常是 @帳號；074 填的不是 @帳號時，後台會請管理員改填 @帳號格式。
 */
export function youtubeChannelKey(url: string | null | undefined): string | null {
  if (typeof url !== 'string') return null
  const match = url
    .trim()
    .match(/^https:\/\/(?:www\.|m\.)?youtube\.com\/(?:@([A-Za-z0-9._-]{3,100})|c\/([A-Za-z0-9._-]{1,100})|user\/([A-Za-z0-9._-]{1,100})|channel\/(UC[A-Za-z0-9_-]{22}))\/?$/)
  if (!match) return null
  if (match[1]) return `handle:${match[1].toLowerCase()}`
  if (match[2]) return `c:${match[2].toLowerCase()}`
  if (match[3]) return `user:${match[3].toLowerCase()}`
  return `channel:${match[4]}`
}

/** 前台用：資料列 → 貼文；格式不對的直接丟掉。 */
export function rowToIdolEmbed(row: IdolEmbedRow): IdolEmbed | null {
  if (!row || typeof row.id !== 'string' || typeof row.platform !== 'string' || typeof row.post_url !== 'string') return null
  if (!(EMBED_PLATFORMS as readonly string[]).includes(row.platform)) return null
  const platform = row.platform as EmbedPlatform
  if (row.post_url.length > EMBED_URL_MAX || !EMBED_URL_PATTERNS[platform].test(row.post_url)) return null
  const sortOrder = typeof row.sort_order === 'number' && Number.isInteger(row.sort_order) ? row.sort_order : 0
  return { id: row.id, platform, postUrl: row.post_url, sortOrder }
}

/** 前台：只留下官方帳號名下的貼文，依順序排好，最多 EMBEDS_PAGE_LIMIT 則。 */
export function selectOfficialEmbeds(embeds: IdolEmbed[], accounts: OfficialAccounts): IdolEmbed[] {
  return embeds
    .filter((embed) => {
      const parsed = parseEmbedUrl(embed.platform, embed.postUrl)
      return parsed !== null && parsed.url === embed.postUrl && isFromOfficialAccount(parsed, accounts)
    })
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .slice(0, EMBEDS_PAGE_LIMIT)
}

/**
 * 點擊後才用到的嵌入資訊（給 client 元件）。
 * 三個平台都用「平台自己網域的嵌入框（iframe）」顯示：平台的程式只在它自己的網域裡執行，
 * 讀不到本站的 cookie、localStorage 或登入狀態（不在本站頁面插入任何第三方 <script>）。
 */
export interface EmbedTarget {
  platform: EmbedPlatform
  /** iframe 網址（平台官方嵌入頁） */
  src: string
  /** iframe 的來源網域：只接受這個網域送來的高度訊息 */
  origin: string
  /** 「到平台看這則」的純文字連結 */
  openUrl: string
}

/**
 * X 是否在站內顯示嵌入框。X 的嵌入頁（platform.twitter.com/embed/Tweet.html）是官方 widgets.js 自己產生的 iframe 網址，
 * 但 X 沒有把它寫成公開文件；若實測顯示不出來或 X 改了網址，把這裡改成 false：X 卡片就只留「到 X 看這則」連結（後台照樣可存網址）。
 */
export const X_INLINE_EMBED = true

export const EMBED_ORIGINS = {
  youtube: 'https://www.youtube-nocookie.com',
  instagram: 'https://www.instagram.com',
  x: 'https://platform.twitter.com',
} as const satisfies Record<EmbedPlatform, string>

export function embedTarget(embed: IdolEmbed): EmbedTarget | null {
  const parsed = parseEmbedUrl(embed.platform, embed.postUrl)
  if (!parsed) return null
  if (parsed.platform === 'youtube') {
    // youtube-nocookie：YouTube 官方的「加強隱私模式」網域
    return { platform: 'youtube', src: `${EMBED_ORIGINS.youtube}/embed/${parsed.videoId}?autoplay=1&rel=0`, origin: EMBED_ORIGINS.youtube, openUrl: parsed.url }
  }
  if (parsed.platform === 'instagram') {
    // Instagram 官方嵌入頁（就是官方 embed.js 會產生的那個 iframe；本站不載 embed.js）
    return { platform: 'instagram', src: `${EMBED_ORIGINS.instagram}/${parsed.kind}/${parsed.code}/embed/captioned/`, origin: EMBED_ORIGINS.instagram, openUrl: parsed.url }
  }
  // X 官方嵌入頁（就是官方 widgets.js 會產生的那個 iframe；本站不載 widgets.js）；dnt=true：不用於個人化
  return { platform: 'x', src: `${EMBED_ORIGINS.x}/embed/Tweet.html?id=${parsed.statusId}&dnt=true&theme=dark`, origin: EMBED_ORIGINS.x, openUrl: parsed.url }
}

export const EMBED_HEIGHT_MIN = 150
export const EMBED_HEIGHT_MAX = 2000

/**
 * 讀平台嵌入框送來的高度訊息（只取一個數字，其餘內容一律不用）：
 * - Instagram：{"type":"MEASURE","details":{"height":N}}（字串或物件）
 * - X：{"twttr.embed":{"method":"twttr.private.resize","params":[{"height":N}]}}
 * 格式不符、不是有限數字都回 null；數字限制在 EMBED_HEIGHT_MIN～MAX。
 */
export function readEmbedHeight(platform: EmbedPlatform, data: unknown): number | null {
  let value: unknown = data
  if (typeof value === 'string') {
    if (value.length > 20_000) return null
    try {
      value = JSON.parse(value)
    } catch {
      return null
    }
  }
  if (!value || typeof value !== 'object') return null
  let height: unknown = null
  if (platform === 'instagram') {
    const msg = value as { type?: unknown; details?: { height?: unknown } | null }
    if (msg.type === 'MEASURE' && msg.details && typeof msg.details === 'object') height = msg.details.height
  } else if (platform === 'x') {
    const msg = (value as Record<string, unknown>)['twttr.embed'] as { method?: unknown; params?: unknown } | undefined
    if (msg && typeof msg === 'object' && msg.method === 'twttr.private.resize' && Array.isArray(msg.params)) {
      const first = msg.params[0] as { height?: unknown } | undefined
      if (first && typeof first === 'object') height = first.height
    }
  }
  if (typeof height !== 'number' || !Number.isFinite(height)) return null
  return Math.min(EMBED_HEIGHT_MAX, Math.max(EMBED_HEIGHT_MIN, Math.round(height)))
}

export interface IdolEmbedValues {
  platform: EmbedPlatform
  post_url: string
  sort_order: number
  is_active: boolean
}

export interface IdolEmbedInput {
  platform?: unknown
  postUrl?: unknown
  sortOrder?: unknown
  isActive?: unknown
}

/** 後台輸入檢查（不含官方帳號比對；那一步要讀 074 欄位，在 server action 做）。 */
export function normalizeIdolEmbedInput(
  input: unknown,
): { value: IdolEmbedValues; parsed: ParsedEmbedUrl } | { error: string } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { error: '資料格式不對。' }
  const raw = input as IdolEmbedInput
  if (typeof raw.platform !== 'string' || !(EMBED_PLATFORMS as readonly string[]).includes(raw.platform)) {
    return { error: '請選平台（Instagram／YouTube／X）。' }
  }
  const platform = raw.platform as EmbedPlatform
  const parsed = parseEmbedUrl(platform, raw.postUrl)
  if (!parsed) {
    const hint =
      platform === 'instagram'
        ? '請貼含帳號的貼文網址，例如 https://www.instagram.com/twicetagram/p/貼文代碼/（電腦版打開貼文時網址列的樣子）。'
        : platform === 'youtube'
          ? '請貼影片網址，例如 https://www.youtube.com/watch?v=影片ID 或 https://youtu.be/影片ID。'
          : '請貼貼文網址，例如 https://x.com/JYPETWICE/status/數字。'
    return { error: `${EMBED_PLATFORM_LABEL[platform]} 網址格式不對。${hint}` }
  }
  let sortOrder = 0
  if (raw.sortOrder !== undefined && raw.sortOrder !== null && raw.sortOrder !== '') {
    const text = String(raw.sortOrder).trim()
    if (!/^\d{1,3}$/.test(text)) return { error: `順序請填 0–${EMBED_SORT_MAX} 的整數。` }
    sortOrder = Number(text)
  }
  if (raw.isActive !== undefined && typeof raw.isActive !== 'boolean') return { error: '上架設定格式不對。' }
  return {
    value: { platform, post_url: parsed.url, sort_order: sortOrder, is_active: raw.isActive ?? true },
    parsed,
  }
}

/** 078 還沒貼：表不存在（42P01／PGRST205／PGRST200）。權限錯誤等其他代碼不算。 */
export function isMissingEmbedsTableError(error: { code?: string | null } | null | undefined): boolean {
  if (!error) return false
  return error.code === '42P01' || error.code === 'PGRST205' || error.code === 'PGRST200'
}
