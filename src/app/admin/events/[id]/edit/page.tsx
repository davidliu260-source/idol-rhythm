export const dynamic = 'force-dynamic'

import Link from 'next/link'
import { ArrowLeft, FileEdit, Lock, AlertTriangle } from 'lucide-react'
import { getCurrentAdmin } from '@/lib/supabase/adminAuth'
import { getSupabaseServerClient } from '@/lib/supabase/serverClient'
import EditEventForm from './EditEventForm'
import type { EditEventFormProps } from './EditEventForm'
import { ticketSaleRowToForm } from '@/lib/admin/ticketSalesForm'
import { regionByCountryName } from '@/lib/regions'

// ── Data fetchers ─────────────────────────────────────────────────────────────

async function getIdolsForForm(): Promise<{
  idols: { id: string; name: string }[]
  idolsError: string | null
}> {
  const supabase = await getSupabaseServerClient()
  if (!supabase) {
    return {
      idols: [],
      idolsError: 'Supabase 環境變數未設定',
    }
  }

  const { data, error } = await supabase
    .from('idols')
    .select('id, name')
    .eq('is_active', true)
    .order('name')

  if (error) {
    return {
      idols: [],
      idolsError: `查詢偶像失敗：${error.code ? `[${error.code}] ` : ''}${error.message}`,
    }
  }

  return {
    idols: (data ?? []) as { id: string; name: string }[],
    idolsError: null,
  }
}

interface EventRow {
  id: string
  idol_id: string
  idol_name: string
  title: string
  type: string
  sub_type: string | null
  status: string
  trust_level: string
  date: string
  start_date: string | null
  end_date: string | null
  date_label: string | null
  time: string | null
  location: string | null
  city: string | null
  venue_name: string | null
  address: string | null
  map_url: string | null
  display_title_zh: string | null
  display_summary_zh: string | null
  location_name_zh: string | null
  translation_status: string | null
  country: string
  country_flag: string
  /** T35（migration 073） */
  country_code?: string | null
  time_status?: string | null
  description: string | null
  tags: string[] | null
  ticket_url: string | null
  stream_url: string | null
  is_published: boolean
  idols?: { id: string } | null
  event_sources?: Array<{
    id: string
    created_at: string
    label: string | null
    type: string | null
    url: string | null
  }> | null
}

async function getEventForEdit(id: string): Promise<EventRow | null> {
  const supabase = await getSupabaseServerClient()
  if (!supabase) return null

  const { data, error } = await supabase
    .from('events')
    .select('*, idols!events_idol_id_fkey(id), event_sources(id, label, type, url, created_at)')
    .eq('id', id)
    .single()

  if (error || !data) {
    if (error) {
      console.error('[admin/events/edit] events query failed', {
        code: error.code ?? null,
        message: error.message ?? null,
        details: error.details ?? null,
        hint: error.hint ?? null,
      })
    }
    return null
  }
  return data as EventRow
}

/** T35：售票階段另外查（不嵌在活動查詢裡），讀取失敗時只停用編輯器、不影響其他欄位。 */
async function getTicketSalesForEdit(id: string): Promise<{ rows: EditEventFormProps['initial']['ticketSales']; error: string | null }> {
  const supabase = await getSupabaseServerClient()
  if (!supabase) return { rows: null, error: 'Supabase 環境變數未設定' }
  const { data, error } = await supabase
    .from('event_ticket_sales')
    .select('id, stage, label, starts_at, ends_at, platform, url, eligibility, eligibility_note, requires_verification, source_url')
    .eq('event_id', id)
    .order('starts_at', { ascending: true, nullsFirst: false })
  if (error) return { rows: null, error: `${error.code ? `[${error.code}] ` : ''}${error.message}` }
  return { rows: (data ?? []).map(ticketSaleRowToForm), error: null }
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default async function AdminEditEventPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params

  const [{ isAdmin }, eventResult, { idols, idolsError }, ticketSalesResult] = await Promise.all([
    getCurrentAdmin(),
    getEventForEdit(id),
    getIdolsForForm(),
    getTicketSalesForEdit(id),
  ])

  // ── Guard: must be admin ───────────────────────────────────────────────────
  if (!isAdmin) {
    return (
      <div className="flex flex-col pt-12 pb-6 px-4 gap-4">
        <Link
          href={`/admin/events/${id}`}
          className="inline-flex items-center gap-1 text-xs text-muted hover:text-text-base"
        >
          <ArrowLeft className="h-3 w-3" />
          返回活動詳情
        </Link>
        <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 px-4 py-4 flex items-start gap-3">
          <Lock className="h-4 w-4 text-amber-400 flex-shrink-0 mt-0.5" />
          <div className="flex flex-col gap-1.5">
            <p className="text-sm font-semibold text-amber-300">需要管理員登入</p>
            <p className="text-xs text-amber-300/70">此頁面僅限已驗證管理員使用。</p>
            <Link
              href="/admin/login"
              className="self-start text-xs font-semibold text-amber-300 underline underline-offset-2"
            >
              前往管理員登入 →
            </Link>
          </div>
        </div>
      </div>
    )
  }

  // ── Event not found ────────────────────────────────────────────────────────
  if (!eventResult) {
    return (
      <div className="flex flex-col pt-12 pb-6 px-4 gap-4">
        <Link
          href="/admin/events"
          className="inline-flex items-center gap-1 text-xs text-muted hover:text-text-base"
        >
          <ArrowLeft className="h-3 w-3" />
          返回活動列表
        </Link>
        <div className="rounded-xl bg-card border border-card-border px-4 py-8 text-center">
          <p className="text-sm text-muted">找不到活動</p>
          <p className="text-xs text-muted/60 mt-1">ID: {id}</p>
        </div>
      </div>
    )
  }

  // ── Guard: must be a draft ─────────────────────────────────────────────────
  if (eventResult.is_published) {
    return (
      <div className="flex flex-col pt-12 pb-6 px-4 gap-4">
        <Link
          href={`/admin/events/${id}`}
          className="inline-flex items-center gap-1 text-xs text-muted hover:text-text-base"
        >
          <ArrowLeft className="h-3 w-3" />
          返回活動詳情
        </Link>
        <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 px-4 py-4 flex items-start gap-3">
          <AlertTriangle className="h-4 w-4 text-amber-400 flex-shrink-0 mt-0.5" />
          <div className="flex flex-col gap-1.5">
            <p className="text-sm font-semibold text-amber-300">已發布活動暫不支援直接編輯</p>
            <p className="text-xs text-amber-300/70 leading-relaxed">
              請先在詳情頁按「下架活動」，將活動改為草稿狀態，再回來編輯。
            </p>
            <Link
              href={`/admin/events/${id}`}
              className="self-start text-xs font-semibold text-amber-300 underline underline-offset-2"
            >
              返回詳情頁 →
            </Link>
          </div>
        </div>
      </div>
    )
  }

  // ── Build initial values for the form ─────────────────────────────────────
  const sortedSources = [...(eventResult.event_sources ?? [])].sort((a, b) =>
    a.created_at === b.created_at ? a.id.localeCompare(b.id) : a.created_at.localeCompare(b.created_at),
  )

  const initial: EditEventFormProps['initial'] = {
    idolId:      eventResult.idols?.id ?? eventResult.idol_id,
    title:       eventResult.title,
    type:        eventResult.type,
    subType:     eventResult.sub_type ?? '',
    status:      eventResult.status,
    date:        eventResult.date,
    startDate:   eventResult.start_date ?? eventResult.date,
    endDate:     eventResult.end_date ?? '',
    dateLabel:   eventResult.date_label ?? '',
    time:        eventResult.time ?? '',
    country:     eventResult.country,
    countryFlag: eventResult.country_flag,
    countryCode: eventResult.country_code ?? regionByCountryName(eventResult.country)?.code ?? '',
    timeStatus:  eventResult.time_status ?? 'unknown',
    ticketSales: ticketSalesResult.rows,
    location:    eventResult.location ?? '',
    city:        eventResult.city ?? '',
    venueName:   eventResult.venue_name ?? '',
    address:     eventResult.address ?? '',
    mapUrl:      eventResult.map_url ?? '',
    description: eventResult.description ?? '',
    displayTitleZh:   eventResult.display_title_zh ?? '',
    displaySummaryZh: eventResult.display_summary_zh ?? '',
    locationNameZh:   eventResult.location_name_zh ?? '',
    translationStatus: eventResult.translation_status ?? 'none',
    tags:        (eventResult.tags ?? []).join(', '),
    ticketUrl:   eventResult.ticket_url ?? '',
    streamUrl:   eventResult.stream_url ?? '',
    sources: sortedSources.length > 0
      ? sortedSources.map((s) => ({ id: s.id, label: s.label ?? '', type: s.type ?? 'unknown', url: s.url ?? '' }))
      : [{ id: null, label: '', type: 'unknown', url: '' }],
  }

  return (
    <div className="flex flex-col gap-0 pt-12 pb-6">
      {/* Header */}
      <div className="px-4 mb-4">
        <Link
          href={`/admin/events/${id}`}
          className="inline-flex items-center gap-1 text-xs text-muted hover:text-text-base mb-3"
        >
          <ArrowLeft className="h-3 w-3" />
          返回活動詳情
        </Link>
        <div className="flex items-center gap-2">
          <FileEdit className="h-5 w-5 text-violet-500" />
          <h1 className="text-xl font-bold text-text-base">編輯草稿活動</h1>
        </div>
        <p className="text-xs text-muted mt-1 truncate">{eventResult.title}</p>
      </div>

      {/* Info banner */}
      <div className="px-4 mb-4">
        <div className="rounded-xl bg-violet-500/10 border border-violet-500/25 px-3 py-2.5">
          <p className="text-xs text-muted leading-snug">
            只可編輯草稿（未發布）活動。可新增、修改、刪除來源（至少一筆）；活動可信度取全部來源中最高者。
          </p>
        </div>
      </div>

      {/* Idol query error */}
      {idolsError && (
        <div className="px-4 mb-4">
          <div className="rounded-xl bg-red-500/10 border border-red-500/25 px-3 py-3">
            <p className="text-xs font-semibold text-red-400 mb-1">偶像清單載入失敗</p>
            <p className="text-xs text-red-400/80 break-all leading-relaxed">{idolsError}</p>
          </div>
        </div>
      )}

      {ticketSalesResult.error && (
        <div className="px-4 mb-4">
          <div className="rounded-xl bg-amber-500/10 border border-amber-500/25 px-3 py-3">
            <p className="text-xs font-semibold text-amber-300 mb-1">售票階段載入失敗（編輯器已停用，其他欄位仍可儲存）</p>
            <p className="text-xs text-amber-300/80 break-all leading-relaxed">{ticketSalesResult.error}</p>
          </div>
        </div>
      )}

      {/* Form */}
      <div className="px-4">
        <EditEventForm eventId={id} idols={idols} initial={initial} />
      </div>
    </div>
  )
}
