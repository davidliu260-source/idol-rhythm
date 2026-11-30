export const dynamic = 'force-dynamic'

import Link from 'next/link'
import { ArrowLeft, Images, Lock } from 'lucide-react'
import { getSupabaseServerClient } from '@/lib/supabase/serverClient'
import { getCurrentAdmin } from '@/lib/supabase/adminAuth'
import { EMBED_PLATFORMS, isMissingEmbedsTableError, type EmbedPlatform } from '@/lib/idolEmbeds'
import EmbedsEditor, { type AdminEmbed } from './EmbedsEditor'

interface EmbedRow {
  id: string
  platform: string
  post_url: string
  sort_order: number
  is_active: boolean
}

interface IdolRow {
  id: string
  slug: string
  name: string
  instagram_url: string | null
  youtube_url: string | null
  x_url: string | null
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

type EmbedsLoad = { status: 'ok'; embeds: AdminEmbed[] } | { status: 'missing' | 'error'; embeds: [] }

async function loadEmbeds(idolId: string): Promise<EmbedsLoad> {
  const supabase = await getSupabaseServerClient()
  if (!supabase) return { status: 'error', embeds: [] }
  const { data, error } = await supabase
    .from('idol_media_embeds')
    .select('id, platform, post_url, sort_order, is_active')
    .eq('idol_id', idolId)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: false })
    .returns<EmbedRow[]>()
  if (error) {
    if (isMissingEmbedsTableError(error)) return { status: 'missing', embeds: [] }
    console.error('[admin idol embeds] read failed', error.code ?? null)
    return { status: 'error', embeds: [] }
  }
  return {
    status: 'ok',
    embeds: (data ?? [])
      .filter((row) => (EMBED_PLATFORMS as readonly string[]).includes(row.platform))
      .map((row) => ({
        id: row.id,
        platform: row.platform as EmbedPlatform,
        postUrl: row.post_url,
        sortOrder: String(row.sort_order ?? ''),
        isActive: row.is_active,
      })),
  }
}

/** 後台：官方動態（藝人主頁豐富化 PR 6，migration 078）。只顯示網址，不載入任何嵌入內容。 */
export default async function AdminIdolEmbedsPage({ params }: { params: Promise<{ id: string }> }) {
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

  const supabase = UUID_RE.test(id) ? await getSupabaseServerClient() : null
  const { data: idol, error: idolError } = supabase
    ? await supabase.from('idols').select('id, slug, name, instagram_url, youtube_url, x_url').eq('id', id).maybeSingle<IdolRow>()
    : { data: null, error: null }

  if (!idol) {
    return (
      <div className="flex flex-col pt-12 pb-6 px-4 gap-4">
        <Link href="/admin/idols" className="inline-flex items-center gap-1 text-xs text-muted hover:text-text-base">
          <ArrowLeft className="h-3 w-3" />
          返回偶像列表
        </Link>
        <div className="rounded-xl bg-card border border-card-border px-4 py-8 text-center">
          <p className="text-sm text-muted">{idolError ? '讀取偶像資料失敗（若 074 還沒貼，請先貼 074）。' : '找不到偶像'}</p>
        </div>
      </div>
    )
  }

  const available = EMBED_PLATFORMS.filter((platform) =>
    platform === 'instagram' ? Boolean(idol.instagram_url) : platform === 'youtube' ? Boolean(idol.youtube_url) : Boolean(idol.x_url),
  )
  const load = await loadEmbeds(idol.id)

  return (
    <div className="flex flex-col pt-12 pb-10">
      <div className="px-4 mb-4">
        <Link href={`/admin/idols/${idol.id}/edit`} className="inline-flex items-center gap-1 text-xs text-muted hover:text-text-base mb-3">
          <ArrowLeft className="h-3 w-3" />
          返回編輯偶像資料
        </Link>
        <div className="flex items-center gap-2">
          <Images className="h-5 w-5 text-violet-500" />
          <h1 className="text-xl font-bold text-text-base">官方動態（照片牆）</h1>
        </div>
        <p className="text-xs text-muted mt-1">{idol.name}</p>
      </div>

      <div className="px-4 mb-4">
        <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 px-3 py-2.5">
          <p className="text-xs text-amber-300/90 leading-snug">
            只收這位藝人官方帳號本人發的貼文（官方帳號以「編輯偶像資料」裡的官方社群連結為準），不收粉絲或轉載帳號。本站只存網址，圖片與影片由平台自己顯示；
            前台訪客要點一下才會載入。貼文刪除或改成不公開後，請把它下架或刪除。
            存檔時 YouTube、X 會向平台確認作者；Instagram 沒辦法自動確認，請自己打開貼文確認是官方帳號發的再貼。
            更換官方帳號或頻道後，請檢查舊貼文是否還是官方的。
          </p>
        </div>
      </div>

      <div className="px-4">
        {load.status === 'ok' ? (
          <EmbedsEditor idolId={idol.id} embeds={load.embeds} available={available} />
        ) : (
          <div className="rounded-xl bg-card border border-card-border px-4 py-4">
            <p className="text-xs text-amber-300/90 leading-snug">
              {load.status === 'missing'
                ? '資料庫還沒有官方動態表。請先在 Supabase SQL Editor 貼上 migration 078，再回來新增。'
                : '讀取官方動態失敗，請重新整理頁面再試。'}
            </p>
          </div>
        )}
      </div>
    </div>
  )
}
