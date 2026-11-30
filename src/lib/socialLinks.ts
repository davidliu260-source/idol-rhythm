/**
 * 藝人官方社群連結（藝人主頁豐富化 PR 3，migration 074）。
 * 只接受對應平台正式網域的 https 網址；前台只顯示通過檢查的連結，後台存檔前也用同一套檢查。
 * 規則和 migration 074 的 CHECK 條件一致（scripts/check-idol-social-links.mjs 會核對兩邊）。
 */

export type SocialPlatform = 'instagram' | 'youtube' | 'x' | 'official_site'

export interface SocialPlatformConfig {
  key: SocialPlatform
  /** idols 表欄位名稱 */
  column: 'instagram_url' | 'youtube_url' | 'x_url' | 'official_site_url'
  label: string
  /** 後台輸入框提示 */
  example: string
  pattern: RegExp
}

/** 顯示順序：IG → YouTube → X → 官網 */
export const SOCIAL_PLATFORMS: readonly SocialPlatformConfig[] = [
  {
    key: 'instagram',
    column: 'instagram_url',
    label: 'Instagram',
    example: 'https://www.instagram.com/twicetagram/',
    pattern: /^https:\/\/(www\.)?instagram\.com\/[A-Za-z0-9._]{1,30}\/?$/,
  },
  {
    key: 'youtube',
    column: 'youtube_url',
    label: 'YouTube',
    example: 'https://www.youtube.com/@TWICE',
    pattern: /^https:\/\/(www\.)?youtube\.com\/(@[A-Za-z0-9._-]{3,30}|channel\/UC[A-Za-z0-9_-]{22}|c\/[A-Za-z0-9._-]{1,100}|user\/[A-Za-z0-9._-]{1,100})\/?$/,
  },
  {
    key: 'x',
    column: 'x_url',
    label: 'X',
    example: 'https://x.com/JYPETWICE',
    pattern: /^https:\/\/(www\.)?(x|twitter)\.com\/[A-Za-z0-9_]{1,15}\/?$/,
  },
  {
    key: 'official_site',
    column: 'official_site_url',
    label: '官方網站',
    example: 'https://twice.jype.com/',
    pattern: /^https:\/\/[A-Za-z0-9.-]+\.[A-Za-z]{2,}(\/[^\s<>"']*)?$/,
  },
] as const

export const SOCIAL_URL_MAX_LENGTH = 300

/** IG／X 的系統路徑（不是帳號），格式雖然合法也不收。只在程式端擋，資料庫 CHECK 不跟著改。 */
const RESERVED_HANDLES: Partial<Record<SocialPlatform, ReadonlySet<string>>> = {
  instagram: new Set(['p', 'reel', 'reels', 'explore', 'stories', 'accounts', 'tv', 'direct', 'about', 'developer', 'legal']),
  x: new Set(['home', 'search', 'explore', 'i', 'intent', 'settings', 'share', 'hashtag', 'messages', 'notifications', 'login', 'signup', 'tos', 'privacy']),
}

function isReservedHandle(platform: SocialPlatform, url: string): boolean {
  const reserved = RESERVED_HANDLES[platform]
  if (!reserved) return false
  const handle = url.replace(/^https:\/\/[^/]+\//, '').replace(/\/$/, '').toLowerCase()
  return reserved.has(handle)
}

export type IdolSocialLinksInput = {
  instagramUrl?: string | null
  youtubeUrl?: string | null
  xUrl?: string | null
  officialSiteUrl?: string | null
}

const FIELD: Record<SocialPlatform, keyof IdolSocialLinksInput> = {
  instagram: 'instagramUrl',
  youtube: 'youtubeUrl',
  x: 'xUrl',
  official_site: 'officialSiteUrl',
}

export function socialField(platform: SocialPlatform): keyof IdolSocialLinksInput {
  return FIELD[platform]
}

/**
 * 後台輸入 → 要存的值。空白 → null；去掉前後空白與 ?查詢字串／#片段（IG 常帶 ?hl=en）。
 * 不合格回 { error }，不自動改網域，避免把錯的帳號悄悄存進去。
 */
export function normalizeSocialUrl(
  platform: SocialPlatform,
  input: string | null | undefined,
): { value: string | null } | { error: string } {
  const config = SOCIAL_PLATFORMS.find((p) => p.key === platform)
  if (!config) return { error: '不支援的平台' }
  if (input != null && typeof input !== 'string') return { error: `${config.label} 網址格式不對` }
  const trimmed = (input ?? '').trim()
  if (!trimmed) return { value: null }
  if (trimmed.length > SOCIAL_URL_MAX_LENGTH) return { error: `${config.label} 網址太長` }
  const withoutQuery = platform === 'official_site' ? trimmed : trimmed.replace(/[?#].*$/, '')
  if (!config.pattern.test(withoutQuery) || isReservedHandle(platform, withoutQuery)) {
    return { error: `${config.label} 網址格式不對，請貼 https 開頭的帳號首頁網址，例如 ${config.example}` }
  }
  return { value: withoutQuery }
}

/** 前台用：依顯示順序回傳通過檢查的連結；資料庫還沒有欄位（074 未貼）時全部是空的，不顯示。 */
export function listIdolSocialLinks(idol: IdolSocialLinksInput): { platform: SocialPlatform; label: string; url: string }[] {
  const links: { platform: SocialPlatform; label: string; url: string }[] = []
  for (const config of SOCIAL_PLATFORMS) {
    const raw = idol[FIELD[config.key]]
    if (typeof raw !== 'string') continue
    const url = raw.trim()
    if (url.length > SOCIAL_URL_MAX_LENGTH || !config.pattern.test(url) || isReservedHandle(config.key, url)) continue
    links.push({ platform: config.key, label: config.label, url })
  }
  return links
}

/** 074 還沒貼時，Postgres／PostgREST 會回「欄位不存在」（42703 / PGRST204）。 */
export function isMissingSocialColumnsError(error: { code?: string | null; message?: string | null } | null): boolean {
  if (!error) return false
  if (error.code === '42703' || error.code === 'PGRST204') return true
  // 有錯誤代碼但不是上面兩個（例如 42501 權限不足）就不是「074 未貼」，不要蓋掉真正原因
  if (error.code) return false
  return /(instagram_url|youtube_url|x_url|official_site_url)/.test(error.message ?? '') && /column|欄位|schema cache/i.test(error.message ?? '')
}
