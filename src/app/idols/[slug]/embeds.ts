import { cache } from 'react'
import { getSupabaseClient } from '@/lib/supabase/client'
import { EMBEDS_PAGE_LIMIT, isMissingEmbedsTableError, rowToIdolEmbed, type IdolEmbed } from '@/lib/idolEmbeds'

/** 最多等 3 秒；逾時當成沒有貼文，不拖住整頁。 */
export const EMBEDS_TIMEOUT_MS = 3000
/** 多讀幾則備用（官方帳號比對不過的會被丟掉），顯示上限是 EMBEDS_PAGE_LIMIT。 */
export const EMBEDS_FETCH_LIMIT = EMBEDS_PAGE_LIMIT * 2

/**
 * 讀 078 的 idol_media_embeds（anon key、伺服器端，頁面仍是 ISR 300）。只讀網址，不向任何平台發請求。
 * 讀不到（078 未貼、錯誤、逾時）回空陣列：「官方動態」區塊不顯示。刻意放在獨立檔案，不改 data.ts。
 */
export const getIdolEmbedsForPage = cache(async (slug: string): Promise<IdolEmbed[]> => {
  const client = getSupabaseClient()
  if (!client || !slug) return []
  try {
    const { data, error } = await client
      .from('idol_media_embeds')
      .select('id, platform, post_url, sort_order, idols!inner(slug)')
      .eq('idols.slug', slug)
      .eq('is_active', true)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: false })
      .limit(EMBEDS_FETCH_LIMIT)
      .abortSignal(AbortSignal.timeout(EMBEDS_TIMEOUT_MS))
    if (error) {
      if (!isMissingEmbedsTableError(error)) console.warn('[idol embeds] read failed', error.code || 'unknown')
      return []
    }
    const embeds: IdolEmbed[] = []
    for (const row of data ?? []) {
      const embed = rowToIdolEmbed(row)
      if (embed) embeds.push(embed)
    }
    return embeds
  } catch {
    console.warn('[idol embeds] read failed', 'exception')
    return []
  }
})
