import { cache } from 'react'
import { getSupabaseClient } from '@/lib/supabase/client'
import { isMissingMembersTableError, rowToIdolMember, sortIdolMembers, type IdolMember } from '@/lib/idolMembers'

/** 最多等 3 秒；逾時當成沒有成員資料，不拖住整頁。 */
export const MEMBERS_TIMEOUT_MS = 3000
/** 一團最多讀幾位（防呆）。 */
export const MEMBERS_LIMIT = 50

/**
 * 讀 076 的 idol_members（anon key、伺服器端，頁面仍是 ISR 300）。只讀在籍成員；RLS 也只給上架藝人的在籍成員。
 * 讀不到（076 未貼、錯誤、逾時）回空陣列：成員區塊不顯示，「成員」人數沿用 idols.member_count。
 * 刻意放在獨立檔案，不改 data.ts。
 */
export const getIdolMembersForPage = cache(async (slug: string): Promise<IdolMember[]> => {
  const client = getSupabaseClient()
  if (!client || !slug) return []
  try {
    const { data, error } = await client
      .from('idol_members')
      .select('id, stage_name, native_name, position, birth_date, nationality, sort_order, idols!inner(slug)')
      .eq('idols.slug', slug)
      .eq('is_active', true)
      .order('sort_order', { ascending: true })
      .order('stage_name', { ascending: true })
      .limit(MEMBERS_LIMIT)
      .abortSignal(AbortSignal.timeout(MEMBERS_TIMEOUT_MS))
    if (error) {
      if (!isMissingMembersTableError(error)) console.warn('[idol members] read failed', error.code || 'unknown')
      return []
    }
    const members: IdolMember[] = []
    for (const row of data ?? []) {
      const member = rowToIdolMember(row)
      if (member) members.push(member)
    }
    return sortIdolMembers(members)
  } catch {
    console.warn('[idol members] read failed', 'exception')
    return []
  }
})
