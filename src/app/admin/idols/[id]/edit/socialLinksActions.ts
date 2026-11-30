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
  slug: string,
  values: SocialLinksFormValues,
): Promise<{ error: string } | { ok: true; saved: SocialLinksFormValues }> {
  const { isAdmin } = await getCurrentAdmin()
  if (!isAdmin) return { error: '需要管理員身份才能編輯官方連結。' }

  const supabase = await getSupabaseServerClient()
  if (!supabase) return { error: 'Supabase 未設定，請檢查環境變數。' }

  const update: Record<string, string | null> = {}
  const saved = {} as SocialLinksFormValues
  for (const platform of SOCIAL_PLATFORMS) {
    const result = normalizeSocialUrl(platform.key, values[platform.key])
    if ('error' in result) return { error: result.error }
    update[platform.column] = result.value
    saved[platform.key] = result.value ?? ''
  }

  const { error } = await supabase.from('idols').update(update).eq('id', idolId)
  if (error) {
    if (isMissingSocialColumnsError(error)) {
      return { error: '資料庫還沒有官方連結欄位：請先在 Supabase SQL Editor 貼上 migration 074。' }
    }
    return { error: `更新失敗：${error.code ? `[${error.code}] ` : ''}${error.message}` }
  }

  revalidatePath(`/admin/idols/${idolId}`)
  revalidatePath(`/admin/idols/${idolId}/edit`)
  if (/^[a-z0-9-]+$/.test(slug)) revalidatePath(`/idols/${slug}`)
  return { ok: true, saved }
}
