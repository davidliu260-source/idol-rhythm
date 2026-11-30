export const dynamic = 'force-dynamic'

import Link from 'next/link'
import { ArrowLeft, Lock, UsersRound } from 'lucide-react'
import { getSupabaseServerClient } from '@/lib/supabase/serverClient'
import { getCurrentAdmin } from '@/lib/supabase/adminAuth'
import { isMissingMembersTableError } from '@/lib/idolMembers'
import MembersEditor, { type AdminMember } from './MembersEditor'

interface MemberRow {
  id: string
  stage_name: string
  native_name: string | null
  position: string | null
  birth_date: string | null
  nationality: string | null
  sort_order: number
  is_active: boolean
  source_url: string | null
}

type MembersLoad = { status: 'ok'; members: AdminMember[] } | { status: 'missing' | 'error'; members: [] }

async function loadMembers(idolId: string): Promise<MembersLoad> {
  const supabase = await getSupabaseServerClient()
  if (!supabase) return { status: 'error', members: [] }
  const { data, error } = await supabase
    .from('idol_members')
    .select('id, stage_name, native_name, position, birth_date, nationality, sort_order, is_active, source_url')
    .eq('idol_id', idolId)
    .order('sort_order', { ascending: true })
    .order('stage_name', { ascending: true })
    .returns<MemberRow[]>()
  if (error) {
    if (isMissingMembersTableError(error)) return { status: 'missing', members: [] }
    console.error('[admin idol members] read failed', error.code ?? null)
    return { status: 'error', members: [] }
  }
  return {
    status: 'ok',
    members: (data ?? []).map((row) => ({
      id: row.id,
      stageName: row.stage_name,
      nativeName: row.native_name ?? '',
      position: row.position ?? '',
      birthDate: row.birth_date ?? '',
      nationality: row.nationality ?? '',
      sortOrder: String(row.sort_order ?? ''),
      isActive: row.is_active,
      sourceUrl: row.source_url ?? '',
    })),
  }
}

/** 後台：成員資料（藝人主頁豐富化 PR 5，migration 076）。 */
export default async function AdminIdolMembersPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { isAdmin } = await getCurrentAdmin()

  if (!isAdmin) {
    return (
      <div className="flex flex-col pt-12 pb-6 px-4 gap-4">
        <Link href={`/admin/idols/${id}`} className="inline-flex items-center gap-1 text-xs text-muted hover:text-text-base">
          <ArrowLeft className="h-3 w-3" />
          返回偶像詳情
        </Link>
        <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 px-4 py-4 flex items-start gap-3">
          <Lock className="h-4 w-4 text-amber-400 flex-shrink-0 mt-0.5" />
          <div className="flex flex-col gap-1.5">
            <p className="text-sm font-semibold text-amber-300">需要管理員登入</p>
            <p className="text-xs text-amber-300/70">此頁面僅限已驗證管理員使用。</p>
            <Link href="/admin/login" className="self-start text-xs font-semibold text-amber-300 underline underline-offset-2">
              前往管理員登入 →
            </Link>
          </div>
        </div>
      </div>
    )
  }

  const supabase = await getSupabaseServerClient()
  const { data: idol } = supabase
    ? await supabase.from('idols').select('id, slug, name, type').eq('id', id).maybeSingle<{ id: string; slug: string; name: string; type: string | null }>()
    : { data: null }

  if (!idol) {
    return (
      <div className="flex flex-col pt-12 pb-6 px-4 gap-4">
        <Link href="/admin/idols" className="inline-flex items-center gap-1 text-xs text-muted hover:text-text-base">
          <ArrowLeft className="h-3 w-3" />
          返回偶像列表
        </Link>
        <div className="rounded-xl bg-card border border-card-border px-4 py-8 text-center">
          <p className="text-sm text-muted">找不到偶像</p>
        </div>
      </div>
    )
  }

  const load = await loadMembers(idol.id)

  return (
    <div className="flex flex-col pt-12 pb-10">
      <div className="px-4 mb-4">
        <Link href={`/admin/idols/${idol.id}/edit`} className="inline-flex items-center gap-1 text-xs text-muted hover:text-text-base mb-3">
          <ArrowLeft className="h-3 w-3" />
          返回編輯偶像資料
        </Link>
        <div className="flex items-center gap-2">
          <UsersRound className="h-5 w-5 text-violet-500" />
          <h1 className="text-xl font-bold text-text-base">成員資料</h1>
        </div>
        <p className="text-xs text-muted mt-1">{idol.name}</p>
      </div>

      <div className="px-4 mb-4">
        <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 px-3 py-2.5">
          <p className="text-xs text-amber-300/90 leading-snug">
            只填官方網站公開的舞台資訊（藝名、原文名、擔當、生日、國籍），不確定就留空；不放本名、身高、體重、血型，也不放照片。
            {idol.type === 'solo' && ' 這位是 solo 藝人，前台不顯示成員區塊。'}
          </p>
        </div>
      </div>

      <div className="px-4">
        {load.status === 'ok' ? (
          <MembersEditor idolId={idol.id} members={load.members} />
        ) : (
          <div className="rounded-xl bg-card border border-card-border px-4 py-4">
            <p className="text-xs text-amber-300/90 leading-snug">
              {load.status === 'missing'
                ? '資料庫還沒有成員表。請先在 Supabase SQL Editor 貼上 migration 076，再回來填寫。'
                : '讀取成員資料失敗，請重新整理頁面再試。'}
            </p>
          </div>
        )}
      </div>
    </div>
  )
}
