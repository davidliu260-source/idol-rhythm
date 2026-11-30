'use server'

import { revalidatePath } from 'next/cache'
import { getSupabaseServerClient } from '@/lib/supabase/serverClient'
import { getCurrentAdmin } from '@/lib/supabase/adminAuth'
import { SOCIAL_PLATFORMS, isMissingSocialColumnsError, normalizeSocialUrl, type SocialPlatform } from '@/lib/socialLinks'

export type SocialLinksFormValues = Record<SocialPlatform, string>

/**
 * 後台「官方社群連結」存檔（藝人主頁豐富化 PR 3）。只更新 074 的 4 個欄位，和主表單分開，
 * 074 還沒貼時不影響其他欄位的編輯。存檔前用和前台、資料庫 CHECK 相同的規則檢查網址。
 */
export async function updateIdolSocialLinks(
  idolId: string,
  values: SocialLinksFormValues,
): Promise<{ error: string } | { ok: true; saved: SocialLinksFormValues }> {
  const { isAdmin } = await getCurrentAdmin()
  if (!isAdmin) return { error: '需要管理員身份才能編輯官方連結。' }

  const supabase = await getSupabaseServerClient()
  if (!supabase) return { error: 'Supabase 未設定，請檢查環境變數。' }

  if (
    typeof idolId !== 'string' || !idolId || !values || typeof values !== 'object' || Array.isArray(values)
    || SOCIAL_PLATFORMS.some((p) => !(p.key in values))
  ) {
    return { error: '資料格式不對，請重新整理後再試。' }
  }

  const update: Record<string, string | null> = {}
  const saved = {} as SocialLinksFormValues
  for (const platform of SOCIAL_PLATFORMS) {
    const result = normalizeSocialUrl(platform.key, values[platform.key])
    if ('error' in result) return { error: result.error }
    update[platform.column] = result.value
    saved[platform.key] = result.value ?? ''
  }

  // 回傳 slug：確認真的有更新到這一列（id 不存在或被權限擋下時是 0 列、不會有 error），
  // 前台要刷新的路徑也用資料庫裡的 slug，不信任前端傳來的值。
  const { data, error } = await supabase.from('idols').update(update).eq('id', idolId).select('slug')
  if (error) {
    if (isMissingSocialColumnsError(error)) {
      return { error: '資料庫還沒有官方連結欄位：請先在 Supabase SQL Editor 貼上 migration 074。' }
    }
    return { error: `更新失敗：${error.code ? `[${error.code}] ` : ''}${error.message}` }
  }

  const slug = (data as { slug: string }[] | null)?.[0]?.slug
  if (!slug) return { error: '找不到這位藝人，或沒有權限修改。' }

  revalidatePath(`/admin/idols/${idolId}`)
  revalidatePath(`/admin/idols/${idolId}/edit`)
  revalidatePath(`/idols/${slug}`)
  return { ok: true, saved }
}
