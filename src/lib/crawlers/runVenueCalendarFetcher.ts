import type { SupabaseClient } from '@supabase/supabase-js'
import { todayInTimeZone } from '../timeZones'
import { getCrawlerSourceByKey, updateRunStatus, type RunStatus } from './crawlerSource'
import { CRAWLER_USER_AGENT_COMPAT } from './userAgent'
import { touchedFromPayload, type TouchedCandidate } from './touchedCandidate'
import {
  isVenueLocation, selectVenueEntries, VENUE_CALENDAR_PARSERS, type CalendarEntry, type VenueIdol,
} from './venueCalendar'
import { venueCalendarConfig, venueTimeZone } from './venueCalendarConfig'

async function fetchHtml(url: string) {
  const response = await fetch(url, {
    headers: { 'User-Agent': CRAWLER_USER_AGENT_COMPAT, Accept: 'text/html' },
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(15_000),
  })
  if (!response.ok) throw new Error(`HTTP ${response.status}：${url}`)
  return response.text()
}

export async function runVenueCalendarFetcher(
  supabase: SupabaseClient,
  { sourceKey, dryRun, sourceId }: { sourceKey: string; dryRun: boolean; sourceId?: string },
) {
  const result = {
    source: 'venue-calendar',
    sourceKey,
    sourceName: null as string | null,
    mode: dryRun ? 'dry-run' as const : 'insert' as const,
    fetched: 0,
    matched: 0,
    skipped_past: 0,
    skipped_unmatched: 0,
    skipped_category: 0,
    skipped_existing_event: 0,
    wouldInsert: 0,
    wouldInsertList: [] as { title: string; date: string; sourceUrl: string }[],
    inserted: 0,
    skipped: 0,
    recheck: 0,
    errors: [] as string[],
    touched: [] as TouchedCandidate[],
    status: 200,
  }

  let statusSourceId = sourceId
  async function finish(status: RunStatus) {
    if (statusSourceId) {
      const statusError = await updateRunStatus(supabase, statusSourceId, {
        last_status: status, last_error: result.errors.join('\n') || null, fetched: result.fetched,
      })
      if (statusError) result.errors.push(statusError)
    }
    result.skipped += result.skipped_past + result.skipped_unmatched +
      result.skipped_category + result.skipped_existing_event
    return result
  }
  try {
    const { source, error } = await getCrawlerSourceByKey(supabase, sourceKey)
    if (!source) {
      result.errors.push(error ?? '找不到 crawler_sources')
      result.status = 500
      return finish('error')
    }
    statusSourceId = source.id
    result.sourceName = source.name
    const config = source.config
    // 依 config.venueKey 找每館設定；網址必須與設定完全相同，才會去抓（不會被資料庫列導去別的網站）。
    const venue = config && typeof config === 'object' ? venueCalendarConfig(config.venueKey) : null
    if (source.parser_type !== 'venue_calendar' || !venue ||
        source.source_url !== venue.listUrl || source.source_type !== 'official_website') {
      result.status = 400
      const configType = !config ? 'null' : typeof config
      const venueKey = config && typeof config === 'object' ? String((config as { venueKey?: unknown }).venueKey ?? 'n/a') : 'n/a'
      result.errors.push(
        `來源設定不符合${venue?.venue.zh ?? '場館'}官方行事曆（parser_type=${source.parser_type}, config 型別=${configType}, venueKey=${venueKey}, source_url=${source.source_url}, source_type=${source.source_type}）`,
      )
      return finish('error')
    }
    const parser = VENUE_CALENDAR_PARSERS[venue.parserId]
    if (!source.is_active) {
      result.errors.push(`來源已停用：${source.name}`)
      return finish('skipped')
    }

    // 場館當地日期（高雄巨蛋＝台北日期，與改版前相同）。
    const today = todayInTimeZone(venueTimeZone(venue))
    const { data: idols, error: idolError } = await supabase.from('idols')
      .select('id, slug, name, alt_names').eq('is_active', true).order('id')
    if (idolError) {
      result.status = 500
      result.errors.push(`讀取 idols 失敗：${idolError.message}`)
      return finish('error')
    }

    const entries: CalendarEntry[] = []
    let previousListFetched = false
    for (const url of parser.listPageUrls(venue, today)) {
      if (previousListFetched && parser.listPageDelayMs) await new Promise((resolve) => setTimeout(resolve, parser.listPageDelayMs))
      previousListFetched = true
      try {
        const list = parser.parseList(await fetchHtml(url), url, venue)
        result.fetched += list.fetched
        entries.push(...list.entries)
      } catch (error) {
        result.status = 502
        result.errors.push(String(error))
        return finish('error')
      }
    }

    const { eligible, ...counts } = selectVenueEntries(entries, (idols ?? []) as VenueIdol[], today, venue.categories)
    Object.assign(result, counts)
    let previousDetailFetched = false
    for (const { entry, idol } of eligible) {
      if (parser.parseDetail && previousDetailFetched) await new Promise((resolve) => setTimeout(resolve, 300))
      previousDetailFetched = true
      try {
        // 只讀列表的場館不抓詳情頁（只收標題、日期、場館、連結）
        const payload = parser.parseDetail
          ? parser.parseDetail(await fetchHtml(entry.sourceUrl), entry, idol.id, source, venue)
          : parser.fromListEntry
            ? parser.fromListEntry(entry, idol.id, source, venue)
            : (() => { throw new Error(`${venue.venue.zh} parser 缺少 parseDetail／fromListEntry`) })()
        if (payload.detected_date < today) {
          result.skipped_past++
          continue
        }

        const [byHash, byUrl] = await Promise.all([
          supabase.from('event_candidates').select('id, content_hash, reviewer_note')
            .eq('source_hash', payload.source_hash).limit(1).maybeSingle(),
          supabase.from('event_candidates').select('id, content_hash, reviewer_note')
            .eq('source_url', payload.source_url).order('created_at').order('id').limit(1).maybeSingle(),
        ])
        if (byHash.error || byUrl.error) throw new Error((byHash.error ?? byUrl.error)!.message)
        const existing = byHash.data ?? byUrl.data
        if (!existing) {
          const { data: events, error } = await supabase.from('events')
            .select('venue_name, address, location_name_zh, location')
            .eq('idol_id', idol.id).eq('date', payload.detected_date)
          if (error) throw new Error(error.message)
          if (events?.some((row) => isVenueLocation(
            venue, row.venue_name, row.address, row.location_name_zh, row.location,
          ))) {
            result.skipped_existing_event++
            continue
          }

          if (dryRun) {
            result.wouldInsert++
            result.wouldInsertList.push({ title: payload.raw_title, date: payload.detected_date, sourceUrl: entry.sourceUrl })
            continue
          }
          const { data, error: insertError } = await supabase.from('event_candidates')
            // 兩種候選（高雄巨蛋詳情頁／只讀列表）的聯集型別 supabase 推不出來；欄位由各 parser 的回傳型別把關
            .insert(payload as Record<string, unknown>).select('id').single()
          if (insertError?.code === '23505') {
            result.skipped++
            continue
          }
          if (insertError) throw new Error(insertError.message)
          result.inserted++
          result.touched.push(touchedFromPayload(data.id, source.id, 'inserted', payload))
          continue
        }

        if (existing.content_hash === payload.content_hash) {
          result.skipped++
          if (!dryRun) result.touched.push(touchedFromPayload(existing.id, source.id, 'unchanged', payload))
          continue
        }
        const backfill = existing.content_hash === null
        if (!dryRun) {
          const note = `[${new Date().toISOString()}] content changed after capture`
          const { error: updateError } = await supabase.from('event_candidates').update({
            content_hash: payload.content_hash,
            ...(backfill ? {} : {
              needs_recheck: true,
              reviewer_note: [existing.reviewer_note, note].filter(Boolean).join('\n'),
            }),
          }).eq('id', existing.id)
          if (updateError) throw new Error(updateError.message)
          result.touched.push(touchedFromPayload(existing.id, source.id, backfill ? 'backfilled_hash' : 'drift', payload))
        }
        if (backfill) result.skipped++
        else result.recheck++
      } catch (error) {
        result.errors.push(`${entry.title}：${String(error)}`)
      }
    }

    if (!dryRun) result.wouldInsert = result.inserted
    return finish(result.errors.length ? 'partial_error' : 'success')
  } catch (error) {
    result.status = 500
    result.errors.push(error instanceof Error ? error.message : String(error))
    return finish('error')
  }
}
