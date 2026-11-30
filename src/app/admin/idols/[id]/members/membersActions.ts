'use server'

import { revalidatePath } from 'next/cache'
import { getSupabaseServerClient } from '@/lib/supabase/serverClient'
import { getCurrentAdmin } from '@/lib/supabase/adminAuth'
import { isMissingMembersTableError, normalizeIdolMemberInput, type IdolMemberInput } from '@/lib/idolMembers'

type ActionResult = { ok: true } | { error: string }

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const MISSING_TABLE = '資料庫還沒有成員表：請先在 Supabase SQL Editor 貼上 migration 076。'

function describeError(error: { code?: string | null; message?: string | null }): string {
  if (isMissingMembersTableError(error)) return MISSING_TABLE
  if (error.code === '23505') return '這位藝人已經有同樣藝名的成員。'
  if (error.code === '23514') return '有欄位不符合資料庫規則（格式或長度），請檢查後再存。'
  // 資料庫原文只記在伺服器 log，不傳回瀏覽器
  console.error('[admin idol members] write failed', error.code || 'unknown', error.message ?? '')
  return `儲存失敗（代碼 ${error.code || 'unknown'}），請稍後再試或回報。`
}

/** 先確認是 admin、id 格式正確，並從資料庫讀 slug（刷新前台用，不信任前端）。 */
type ServerClient = NonNullable<Awaited<ReturnType<typeof getSupabaseServerClient>>>
type Prepared = { error: string } | { supabase: ServerClient; slug: string }

async function prepare(idolId: unknown, memberId?: unknown): Promise<Prepared> {
  const { isAdmin } = await getCurrentAdmin()
  if (!isAdmin) return { error: '需要管理員身份才能編輯成員。' }
  if (typeof idolId !== 'string' || !UUID_RE.test(idolId)) return { error: '藝人 id 格式不對。' }
  if (memberId !== undefined && (typeof memberId !== 'string' || !UUID_RE.test(memberId))) {
    return { error: '成員 id 格式不對。' }
  }
  const supabase = await getSupabaseServerClient()
  if (!supabase) return { error: 'Supabase 未設定，請檢查環境變數。' }
  const { data: idol, error } = await supabase.from('idols').select('slug').eq('id', idolId).maybeSingle<{ slug: string }>()
  if (error || !idol) return { error: '找不到這位藝人，或沒有權限。' }
  return { supabase, slug: idol.slug }
}

function refresh(idolId: string, slug: string) {
  revalidatePath(`/admin/idols/${idolId}/members`)
  revalidatePath(`/idols/${slug}`)
}

export async function createIdolMember(idolId: string, input: IdolMemberInput): Promise<ActionResult> {
  const ready = await prepare(idolId)
  if ('error' in ready) return { error: ready.error }
  const normalized = normalizeIdolMemberInput(input)
  if ('error' in normalized) return { error: normalized.error }
  const { data, error } = await ready.supabase
    .from('idol_members')
    .insert({ idol_id: idolId, ...normalized.value })
    .select('id')
  if (error) return { error: describeError(error) }
  if (!data || data.length === 0) return { error: '沒有新增成功（可能沒有權限）。' }
  refresh(idolId, ready.slug)
  return { ok: true }
}

export async function updateIdolMember(idolId: string, memberId: string, input: IdolMemberInput): Promise<ActionResult> {
  const ready = await prepare(idolId, memberId)
  if ('error' in ready) return { error: ready.error }
  const normalized = normalizeIdolMemberInput(input)
  if ('error' in normalized) return { error: normalized.error }
  const { data, error } = await ready.supabase
    .from('idol_members')
    .update(normalized.value)
    .eq('id', memberId)
    .eq('idol_id', idolId)
    .select('id')
  if (error) return { error: describeError(error) }
  if (!data || data.length === 0) return { error: '找不到這位成員，或沒有權限修改。' }
  refresh(idolId, ready.slug)
  return { ok: true }
}

export async function deleteIdolMember(idolId: string, memberId: string): Promise<ActionResult> {
  const ready = await prepare(idolId, memberId)
  if ('error' in ready) return { error: ready.error }
  const { data, error } = await ready.supabase
    .from('idol_members')
    .delete()
    .eq('id', memberId)
    .eq('idol_id', idolId)
    .select('id')
  if (error) return { error: describeError(error) }
  if (!data || data.length === 0) return { error: '找不到這位成員，或沒有權限刪除。' }
  refresh(idolId, ready.slug)
  return { ok: true }
}
