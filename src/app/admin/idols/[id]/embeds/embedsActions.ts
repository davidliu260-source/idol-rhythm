'use server'

import { revalidatePath } from 'next/cache'
import { getSupabaseServerClient } from '@/lib/supabase/serverClient'
import { getCurrentAdmin } from '@/lib/supabase/adminAuth'
import {
  EMBED_PLATFORM_LABEL,
  EMBED_SORT_MAX,
  isFromOfficialAccount,
  isMissingEmbedsTableError,
  normalizeIdolEmbedInput,
  officialHandle,
  youtubeChannelKey,
  type IdolEmbedInput,
} from '@/lib/idolEmbeds'
import { lookupYoutubeChannelKey } from './youtubeChannel'
import { lookupXAuthorHandle } from './xAuthor'

type ActionResult = { ok: true } | { error: string }

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MISSING_TABLE = '資料庫還沒有官方動態表：請先在 Supabase SQL Editor 貼上 migration 078。'

function describeError(error: { code?: string | null; message?: string | null }): string {
  if (isMissingEmbedsTableError(error)) return MISSING_TABLE
  if (error.code === '23505') return '這則貼文已經加過了。'
  if (error.code === '23514') return '資料庫拒絕：網址格式不對，或不是這位藝人已填的官方帳號發的貼文。'
  // 資料庫原文只記在伺服器 log，不傳回瀏覽器
  console.error('[admin idol embeds] write failed', error.code || 'unknown', error.message ?? '')
  return `儲存失敗（代碼 ${error.code || 'unknown'}），請稍後再試或回報。`
}

interface IdolAccounts {
  slug: string
  instagram_url: string | null
  youtube_url: string | null
  x_url: string | null
}

type ServerClient = NonNullable<Awaited<ReturnType<typeof getSupabaseServerClient>>>
type Prepared = { error: string } | { supabase: ServerClient; idol: IdolAccounts }

/** 先確認是 admin、id 格式正確，並從資料庫讀 slug 與 074 官方帳號（不信任前端）。 */
async function prepare(idolId: unknown, embedId?: unknown): Promise<Prepared> {
  const { isAdmin } = await getCurrentAdmin()
  if (!isAdmin) return { error: '需要管理員身份才能編輯官方動態。' }
  if (typeof idolId !== 'string' || !UUID_RE.test(idolId)) return { error: '藝人 id 格式不對。' }
  if (embedId !== undefined && (typeof embedId !== 'string' || !UUID_RE.test(embedId))) return { error: '貼文 id 格式不對。' }
  const supabase = await getSupabaseServerClient()
  if (!supabase) return { error: 'Supabase 未設定，請檢查環境變數。' }
  const { data: idol, error } = await supabase
    .from('idols')
    .select('slug, instagram_url, youtube_url, x_url')
    .eq('id', idolId)
    .maybeSingle<IdolAccounts>()
  if (error || !idol) return { error: '找不到這位藝人，或沒有權限（若 074 還沒貼，請先貼 074）。' }
  return { supabase, idol }
}

function refresh(idolId: string, slug: string) {
  revalidatePath(`/admin/idols/${idolId}/embeds`)
  revalidatePath(`/idols/${slug}`)
}

export async function createIdolEmbed(idolId: string, input: IdolEmbedInput): Promise<ActionResult> {
  const ready = await prepare(idolId)
  if ('error' in ready) return { error: ready.error }
  const normalized = normalizeIdolEmbedInput(input)
  if ('error' in normalized) return { error: normalized.error }
  const { parsed, value } = normalized
  const accounts = { instagramUrl: ready.idol.instagram_url, youtubeUrl: ready.idol.youtube_url, xUrl: ready.idol.x_url }
  const label = EMBED_PLATFORM_LABEL[value.platform]
  if (!isFromOfficialAccount(parsed, accounts)) {
    const filled = value.platform === 'instagram' ? accounts.instagramUrl : value.platform === 'youtube' ? accounts.youtubeUrl : accounts.xUrl
    return {
      error: filled
        ? `這則不是官方 ${label} 帳號（${filled}）發的貼文；只收官方帳號本人發的貼文。`
        : `這位藝人還沒填官方 ${label} 帳號：請先在「編輯偶像資料」的官方社群連結填好，再加貼文。`,
    }
  }
  if (parsed.platform === 'youtube') {
    const officialKey = youtubeChannelKey(accounts.youtubeUrl)
    if (!officialKey) return { error: '官方 YouTube 頻道網址格式無法比對，請在官方社群連結改用 https://www.youtube.com/@帳號 的格式。' }
    const lookup = await lookupYoutubeChannelKey(parsed.url)
    if ('error' in lookup) return { error: lookup.error }
    if (lookup.key !== officialKey) {
      return {
        error: !officialKey.startsWith('handle:')
          ? '官方 YouTube 頻道請改用 https://www.youtube.com/@帳號 的格式（c/、user/、channel/ 格式無法和影片頻道比對），改好後再試。'
          : `這支影片不是官方 YouTube 頻道（${accounts.youtubeUrl}）發的；只收官方頻道本人上傳的影片。`,
      }
    }
  }
  if (parsed.platform === 'x') {
    // X 網址裡的帳號可以亂填（只看數字 ID），所以再向 X 官方 oEmbed 確認真正的作者
    const lookup = await lookupXAuthorHandle(parsed.url)
    if ('error' in lookup) return { error: lookup.error }
    if (lookup.handle === null || lookup.handle !== officialHandle('x', accounts.xUrl)) {
      return { error: `這則貼文實際上不是官方 X 帳號（${accounts.xUrl}）發的；只收官方帳號本人發的貼文。` }
    }
  }
  const { data, error } = await ready.supabase
    .from('idol_media_embeds')
    .insert({ idol_id: idolId, ...value })
    .select('id')
  if (error) return { error: describeError(error) }
  if (!data || data.length === 0) return { error: '沒有新增成功（可能沒有權限）。' }
  refresh(idolId, ready.idol.slug)
  return { ok: true }
}

/** 只改順序與上架；網址要改就刪掉重加（重新檢查官方帳號）。 */
export async function updateIdolEmbed(
  idolId: string,
  embedId: string,
  input: { sortOrder?: unknown; isActive?: unknown },
): Promise<ActionResult> {
  const ready = await prepare(idolId, embedId)
  if ('error' in ready) return { error: ready.error }
  if (!input || typeof input !== 'object') return { error: '資料格式不對。' }
  const text = input.sortOrder === undefined || input.sortOrder === null ? '' : String(input.sortOrder).trim()
  if (text !== '' && !/^\d{1,3}$/.test(text)) return { error: `順序請填 0–${EMBED_SORT_MAX} 的整數。` }
  if (typeof input.isActive !== 'boolean') return { error: '上架設定格式不對。' }
  const { data, error } = await ready.supabase
    .from('idol_media_embeds')
    .update({ sort_order: text === '' ? 0 : Number(text), is_active: input.isActive })
    .eq('id', embedId)
    .eq('idol_id', idolId)
    .select('id')
  if (error) return { error: describeError(error) }
  if (!data || data.length === 0) return { error: '找不到這則貼文，或沒有權限修改。' }
  refresh(idolId, ready.idol.slug)
  return { ok: true }
}

export async function deleteIdolEmbed(idolId: string, embedId: string): Promise<ActionResult> {
  const ready = await prepare(idolId, embedId)
  if ('error' in ready) return { error: ready.error }
  const { data, error } = await ready.supabase
    .from('idol_media_embeds')
    .delete()
    .eq('id', embedId)
    .eq('idol_id', idolId)
    .select('id')
  if (error) return { error: describeError(error) }
  if (!data || data.length === 0) return { error: '找不到這則貼文，或沒有權限刪除。' }
  refresh(idolId, ready.idol.slug)
  return { ok: true }
}
