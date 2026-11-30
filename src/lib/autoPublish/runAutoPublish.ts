import { evaluateCandidates, AUTO_PUBLISH_RULE_VERSION } from './evaluateCandidate'
import type { CandidateInput, EvaluationContext, ExistingEventInput, PublishTrustLevel, ParkReason } from './evaluateCandidate'
import { inferEventType } from './inferEventType'
import type { InferRule } from './inferEventType'
import { resolveCandidateLocation, planLocationFill, buildAutofillMetaEntry, appendAutofillMeta } from './locationFill'
import type { FillColumn, LocationGuards, AutofillMetaEntry } from './locationFill'
import { EMPTY_SHELL_REASON, hasMinimumContentOrOfficialNotice, TITLE_CITY_COUNTS_AS_CONTENT } from './minimumContent'
import { factsOnlyNoticeTicketUrl, isFactsOnlyNoticeCandidate } from '../officialNotice'
import { normalizeCrawledEvent } from '../crawlers/taiwanEventCleanup'
import type { TouchedCandidate } from '../crawlers/touchedCandidate'
import { inferRegionFields } from '../regionInference'
import { resolveCountryFields } from '../regions'
import { venueCalendarCountryCode, venueCalendarFields, type TicketSaleInsert } from './venueCalendarFields'
export type { TicketSaleInsert } from './venueCalendarFields'

export interface CandidateRow extends CandidateInput {
  detected_event_sub_type?: string | null
  display_summary_zh?: string | null
  translation_status?: string | null
  translation_source?: string | null
  translation_updated_at?: string | null
  detected_date_label?: string | null
  detected_map_url?: string | null
}
export interface EventRow extends ExistingEventInput { location_autofill_meta?: unknown }
export type LocationPatch = Partial<Record<FillColumn, string>> & { location_autofilled_at: string; location_autofill_meta: AutofillMetaEntry[] }
export type PublishPatch = Partial<LocationPatch> & { is_published: true; published_at: string; auto_published_at: string; auto_publish_rule_version: typeof AUTO_PUBLISH_RULE_VERSION; trust_level: PublishTrustLevel; auto_publish_blocked_reason?: null }
export interface DraftEventInsert {
  idol_id: string; idol_name: string; title: string; type: string; sub_type: string | null
  status: 'confirmed'; trust_level: PublishTrustLevel
  date: string; start_date: string; end_date: string | null; date_label: string | null
  time: string | null; time_status: 'unknown' | 'announced'
  /** T35：country_code 推不出來為 NULL；country／country_flag 是 NOT NULL 舊欄位，推不出來照舊 ''。 */
  country_code: string | null; country: string; country_flag: string; location: null; description: null
  display_title_zh: string | null; display_summary_zh: string | null; location_name_zh: string | null
  translation_status: string; translation_source: string | null; translation_updated_at: string | null
  city: string | null; venue_name: string | null; address: string | null; map_url: string | null
  tags: string[]; ticket_url: string | null; stream_url: null; is_published: false; published_at: null
  auto_publish_rule_version: typeof AUTO_PUBLISH_RULE_VERSION; auto_published_at: null; auto_publish_blocked: false
  auto_publish_blocked_reason: typeof EMPTY_SHELL_REASON | null
  location_autofilled_at: string | null; location_autofill_meta: AutofillMetaEntry[] | null
}
export interface EventSourceInsert { event_id: string; level: PublishTrustLevel; label: string; type: string; url: string | null }
type Failure = { error: string }
type Updated = { updated: number } | Failure
export interface AutoPublishStore {
  readAutoPublishEnabled(): Promise<{ enabled: boolean } | Failure>
  loadContext(candidateIds: string[]): Promise<{ candidates: CandidateRow[]; ctx: EvaluationContext; idolNames: Map<string, string> } | Failure>
  getEvent(eventId: string): Promise<EventRow | null | Failure>
  insertDraftEvent(row: DraftEventInsert): Promise<{ id: string } | Failure>
  linkCandidate(candidateId: string, eventId: string): Promise<Updated>
  hasEventSourceUrl(eventId: string, url: string): Promise<boolean | Failure>
  insertEventSource(row: EventSourceInsert): Promise<{ ok: true } | Failure>
  /** T35 B-3：場館行事曆的一般售票時間（需 migration 073 的 event_ticket_sales）。 */
  insertTicketSale(row: TicketSaleInsert): Promise<{ ok: true } | Failure>
  publishEvent(eventId: string, patch: PublishPatch, guards: LocationGuards): Promise<Updated>
  fillEventLocation(eventId: string, patch: LocationPatch, guards: LocationGuards): Promise<Updated>
  markCandidateApproved(candidateId: string): Promise<Updated>
  parkCandidate(candidateId: string, reason: ParkReason): Promise<Updated>
}
export interface AutoPublishRunReport {
  ran: boolean; switch: 'on' | 'off' | 'read_error'
  reason?: 'switch_off' | 'switch_read_error' | 'context_error' | 'crawler_dry_run' | 'exception'
  ruleVersion: typeof AUTO_PUBLISH_RULE_VERSION; touched: number; evaluated: number
  created: Array<{ candidateId: string; eventId: string; trustLevel: PublishTrustLevel; locationPending: boolean; typeRule: InferRule; cleanupRules?: string[] }>
  held: Array<{ candidateId: string; eventId: string; target: 'create_event' }>
  publishedExisting: Array<{ candidateId: string; eventId: string; trustLevel: PublishTrustLevel; filledFields: FillColumn[] }>
  locationFilled: Array<{ candidateId: string; eventId: string; fields: Partial<Record<FillColumn, string>> }>
  /** T35 B-4：同藝人＋同日＋同城併入既有活動（只加來源、連結候選，不建新列）。 */
  merged: Array<{ candidateId: string; eventId: string; sourceAdded: boolean }>
  parked: Partial<Record<ParkReason, number>>; skipped: Record<string, number>
  errors: Array<{ candidateId: string; eventId: string | null; step: string; message: string }>
}
export function emptyAutoPublishReport(): AutoPublishRunReport {
  return { ran: false, switch: 'off', ruleVersion: AUTO_PUBLISH_RULE_VERSION, touched: 0, evaluated: 0, created: [], held: [], publishedExisting: [], locationFilled: [], merged: [], parked: {}, skipped: {}, errors: [] }
}
const message = (e: unknown) => e instanceof Error ? e.message : String(e)
async function safe<T>(call: () => Promise<T>): Promise<T | Failure> {
  try { return await call() } catch (e) { return { error: message(e) } }
}
const failed = (value: unknown): value is Failure => !!value && typeof value === 'object' && 'error' in value
const visible = (e: ExistingEventInput) => e.is_published && ['official','media','aggregator'].includes(e.trust_level) && e.status !== 'cancelled'
export async function runAutoPublish(store: AutoPublishStore, input: { touched: TouchedCandidate[]; now: Date }): Promise<AutoPublishRunReport> {
  const report = emptyAutoPublishReport()
  const touched = new Map<string, TouchedCandidate>()
  for (const item of input.touched) if (!touched.has(item.candidateId)) touched.set(item.candidateId, item)
  report.touched = touched.size
  const enabled = await safe(() => store.readAutoPublishEnabled())
  if (failed(enabled)) { report.switch = 'read_error'; report.reason = 'switch_read_error'; return report }
  if (!enabled.enabled) { report.reason = 'switch_off'; return report }
  report.switch = 'on'; report.ran = true
  if (!touched.size) return report
  const loaded = await safe(() => store.loadContext(Array.from(touched.keys())))
  if (failed(loaded)) {
    report.ran = false; report.reason = 'context_error'
    report.errors.push({ candidateId: '', eventId: null, step: 'context', message: loaded.error })
    return report
  }
  const { candidates, ctx, idolNames } = loaded
  const decisions = evaluateCandidates(candidates, { ...ctx, now: input.now })
  const handledEventIds = new Set<string>()
  /** T35 B-4：本批建立並上架的活動（候選 id → 活動 id），給同批的 merge 決策對應。 */
  const createdEventByCandidate = new Map<string, string>()
  const at = input.now.toISOString()
  const skip = (reason: string) => { report.skipped[reason] = (report.skipped[reason] ?? 0) + 1 }
  // T35 B-4：併入同批較早候選的 merge 決策要等那一場建好，所以放到最後處理。
  const ordered = [...decisions.filter(d => !(d.action === 'merge' && d.mergeWithCandidateId)), ...decisions.filter(d => d.action === 'merge' && d.mergeWithCandidateId)]
  for (const d of ordered) {
    report.evaluated++
    const c = candidates.find(c => c.id === d.candidateId)!
    let eventId: string | null = null
    let step = 'evaluate'
    const error = (s: string, text: string) => { report.errors.push({ candidateId: c.id, eventId, step: s, message: text }) }
    const requireResult = <T>(v: T | Failure): T => { if (failed(v)) throw new Error(v.error); return v }
    const location = () => resolveCandidateLocation({ candidate: c, freshLocation: touched.get(c.id)?.freshLocation ?? null })
    const fill = (e: EventRow): { patch: LocationPatch; guards: LocationGuards; fields: Partial<Record<FillColumn, string>> } | null => {
      const resolved = location()
      const plan = resolved && planLocationFill(e, resolved.location)
      if (!plan) return null
      const meta = appendAutofillMeta(e.location_autofill_meta, buildAutofillMetaEntry({ filledAt: at, candidateId: c.id, crawlerSourceId: d.crawlerSourceId, fields: plan.fields }))
      if (failed(meta)) { error('location_meta', meta.error); return null }
      return { fields: plan.fields, guards: plan.guards, patch: { ...plan.fields, location_autofilled_at: at, location_autofill_meta: meta } }
    }
    // MUST #10：YG／SMTOWN 公告只留事實，不帶摘要；官方公告連結算進最低內容。
    const factsOnlyNotice = isFactsOnlyNoticeCandidate(c, d.parserType)
    const sourceRow = (id: string, trustLevel: PublishTrustLevel): EventSourceInsert => ({ event_id: id, level: trustLevel, label: c.source_name ?? ctx.crawlerSources.find(s => s.id === d.crawlerSourceId)?.name ?? '候選來源', type: c.source_type ?? 'unknown', url: c.source_url })
    try {
      if (d.action === 'park') {
        if (c.review_status !== 'pending') { skip('approved_not_parked'); continue }
        step = 'park'
        const r = requireResult(await safe(() => store.parkCandidate(c.id, d.parkReason)))
        if (r.updated) report.parked[d.parkReason] = (report.parked[d.parkReason] ?? 0) + 1
        continue
      }
      if (d.action === 'skip') {
        skip(d.skipReason)
        if (!['already_published','source_url_matches_published_event'].includes(d.skipReason)) continue
        eventId = d.existingEventId
        if (d.skipReason === 'source_url_matches_published_event') {
          const ids = new Set(ctx.eventSources.filter(s => s.url?.trim() === c.source_url?.trim()).flatMap(s => ctx.events.filter(e => e.id === s.event_id && visible(e)).map(e => e.id)))
          if (ids.size !== 1) { skip('location_ambiguous'); continue }
          eventId = Array.from(ids)[0]
        }
        if (!eventId) continue
        if (handledEventIds.has(eventId)) { skip('duplicate_event_in_run'); continue }
        step = 'get_event'
        const e = requireResult(await safe(() => store.getEvent(eventId!)))
        if (!e || !visible(e)) { skip('event_state_changed'); continue }
        const planned = fill(e)
        if (!planned) { skip('location.no_fill'); continue }
        step = 'location'
        const r = requireResult(await safe(() => store.fillEventLocation(eventId!, planned.patch, planned.guards)))
        if (!r.updated) { skip('location_conflict'); continue }
        handledEventIds.add(eventId)
        report.locationFilled.push({ candidateId: c.id, eventId, fields: planned.fields })
        continue
      }
      if (d.action === 'merge') {
        eventId = d.existingEventId ?? (d.mergeWithCandidateId ? createdEventByCandidate.get(d.mergeWithCandidateId) ?? null : null)
        // T35 審查 S1：只併進已發布的活動。本批剛建立並發布成功的（createdEventByCandidate）已確認；
        // 其他（DB 既有）連結前重新讀一次，狀態變了（下架、封鎖、取消）就不併。
        if (eventId && !(d.mergeWithCandidateId && createdEventByCandidate.get(d.mergeWithCandidateId) === eventId)) {
          step = 'get_event'
          const target = requireResult(await safe(() => store.getEvent(eventId!)))
          if (!target || !visible(target) || target.auto_publish_blocked) eventId = null
        }
        if (!eventId) {
          // 同批較早的那一場沒有成功上架（被擋、空殼或寫入失敗）：不建新列，交給人工。
          if (c.review_status !== 'pending') { skip('approved_not_parked'); continue }
          step = 'park'
          const r = requireResult(await safe(() => store.parkCandidate(c.id, 'duplicate')))
          if (r.updated) report.parked.duplicate = (report.parked.duplicate ?? 0) + 1
          continue
        }
        let sourceAdded = false
        step = 'event_source'
        if (c.source_url && !requireResult(await safe(() => store.hasEventSourceUrl(eventId!, c.source_url!)))) {
          requireResult(await safe(() => store.insertEventSource(sourceRow(eventId!, d.trustLevel))))
          sourceAdded = true
        }
        step = 'link'
        if (!requireResult(await safe(() => store.linkCandidate(c.id, eventId!))).updated) { error(step, 'candidate link conflict'); continue }
        report.merged.push({ candidateId: c.id, eventId, sourceAdded })
        continue
      }
      const publishBase = (trust: PublishTrustLevel): PublishPatch => ({ is_published: true, published_at: at, auto_published_at: at, auto_publish_rule_version: AUTO_PUBLISH_RULE_VERSION, trust_level: trust })
      if (d.target === 'create_event') {
        const inferred = inferEventType(c, d.parserType)
        if (!inferred.type) { error('event_type', inferred.rule); continue }
        const resolved = location()
        const fields = resolved ? planLocationFill({}, resolved.location)?.fields ?? {} : {}
        const normalized = normalizeCrawledEvent({
          rawTitle: c.raw_title!,
          sourceName: c.source_name ?? ctx.crawlerSources.find(s => s.id === d.crawlerSourceId)?.name,
          venueName: fields.venue_name ?? c.detected_venue_name,
          locationText: c.location_name_zh,
          city: fields.city,
          type: inferred.type,
          subType: inferred.subType,
        })
        const displaySummaryZh = factsOnlyNotice ? null : c.display_summary_zh ?? null
        const ticketUrl = factsOnlyNoticeTicketUrl(c, d.parserType)
        const hasContent = hasMinimumContentOrOfficialNotice({
          ...fields,
          city: TITLE_CITY_COUNTS_AS_CONTENT ? normalized.city : fields.city,
          location_name_zh: c.location_name_zh,
          display_summary_zh: displaySummaryZh,
          ticket_url: ticketUrl,
        }, { factsOnlyNotice, officialNoticeUrl: c.source_url })
        if (hasContent && !fields.city && normalized.city) fields.city = normalized.city
        const hasLocation = Object.keys(fields).length > 0
        // T35 B-1：國家由城市／場館／地點推；B-3：場館行事曆帶入開演時間、官方售票連結。
        const venueFields = venueCalendarFields(c, d.parserType)
        // 亞洲場次 PR 2：場館行事曆候選帶了國家代碼就用它；否則照舊由城市／場館推
        const venueCountry = venueCalendarCountryCode(c, d.parserType)
        const region = venueCountry
          ? resolveCountryFields({ countryCode: venueCountry })
          : inferRegionFields({ city: fields.city ?? normalized.city, venueName: fields.venue_name ?? c.detected_venue_name, location: c.location_name_zh, address: fields.address ?? c.detected_address })
        const row: DraftEventInsert = {
          idol_id: c.detected_idol_id!, idol_name: idolNames.get(c.detected_idol_id!) ?? '', title: normalized.title, type: normalized.type ?? inferred.type, sub_type: normalized.subType,
          status: 'confirmed', trust_level: d.trustLevel,
          date: (c.detected_start_date ?? c.detected_date)!, start_date: (c.detected_start_date ?? c.detected_date)!, end_date: c.detected_end_date ?? null, date_label: c.detected_date_label ?? null,
          time: venueFields.time, time_status: venueFields.timeStatus ?? 'unknown',
          country_code: region.country_code, country: region.country, country_flag: region.country_flag, location: null, description: null,
          display_title_zh: c.display_title_zh ?? null, display_summary_zh: displaySummaryZh, location_name_zh: c.location_name_zh ?? null,
          translation_status: c.translation_status ?? 'none', translation_source: c.translation_source ?? null, translation_updated_at: c.translation_updated_at ?? null,
          city: fields.city ?? null, venue_name: fields.venue_name ?? null, address: fields.address ?? null, map_url: c.detected_map_url ?? null,
          tags: [], ticket_url: ticketUrl ?? venueFields.ticketUrl, stream_url: null, is_published: false, published_at: null, auto_publish_rule_version: AUTO_PUBLISH_RULE_VERSION, auto_published_at: null, auto_publish_blocked: false,
          auto_publish_blocked_reason: hasContent ? null : EMPTY_SHELL_REASON,
          location_autofilled_at: hasLocation ? at : null,
          location_autofill_meta: hasLocation ? [buildAutofillMetaEntry({ filledAt: at, candidateId: c.id, crawlerSourceId: d.crawlerSourceId, fields })] : null,
        }
        step = 'insert_draft'
        eventId = requireResult(await safe(() => store.insertDraftEvent(row))).id
        step = 'link'
        if (!requireResult(await safe(() => store.linkCandidate(c.id, eventId!))).updated) { error(step, 'candidate link conflict'); continue }
        step = 'event_source'
        requireResult(await safe(() => store.insertEventSource(sourceRow(eventId!, d.trustLevel))))
        if (venueFields.sale) {
          // 售票階段寫入失敗不擋上架（例如 073 尚未套用），只記錯誤。
          step = 'ticket_sale'
          const sale = await safe(() => store.insertTicketSale({ ...venueFields.sale!, event_id: eventId! }))
          if (failed(sale)) error(step, sale.error)
        }
        if (!hasContent) {
          report.held.push({ candidateId: c.id, eventId, target: d.target })
          continue
        }
        step = 'publish'
        if (!requireResult(await safe(() => store.publishEvent(eventId!, publishBase(d.trustLevel), {}))).updated) { error(step, 'event state changed'); continue }
        handledEventIds.add(eventId)
        createdEventByCandidate.set(c.id, eventId)
        report.created.push({ candidateId: c.id, eventId, trustLevel: d.trustLevel, locationPending: !hasLocation && !c.location_name_zh?.trim(), typeRule: inferred.rule, cleanupRules: normalized.rules })
      } else {
        eventId = d.existingEventId
        if (!eventId) { error('get_event', 'missing existing event id'); continue }
        if (handledEventIds.has(eventId)) { skip('duplicate_event_in_run'); continue }
        step = 'get_event'
        const e = requireResult(await safe(() => store.getEvent(eventId!)))
        if (!e || e.is_published !== false || e.auto_publish_blocked !== false || e.status === 'cancelled') { skip('event_state_changed'); continue }
        const planned = fill(e)
        if (!hasMinimumContentOrOfficialNotice({ ...e, ...planned?.fields }, { factsOnlyNotice, officialNoticeUrl: c.source_url })) { skip(EMPTY_SHELL_REASON); continue }
        step = 'event_source'
        if (c.source_url && !requireResult(await safe(() => store.hasEventSourceUrl(eventId!, c.source_url!)))) requireResult(await safe(() => store.insertEventSource(sourceRow(eventId!, d.trustLevel))))
        const levels: PublishTrustLevel[] = ['official', 'media', 'aggregator']
        const old = levels.indexOf(e.trust_level as PublishTrustLevel)
        const trust = old >= 0 && old < levels.indexOf(d.trustLevel) ? e.trust_level as PublishTrustLevel : d.trustLevel
        const patch: PublishPatch = { ...publishBase(trust), ...planned?.patch }
        if (e.auto_publish_blocked_reason === EMPTY_SHELL_REASON) patch.auto_publish_blocked_reason = null
        step = 'publish'
        const r = requireResult(await safe(() => store.publishEvent(eventId!, patch, planned?.guards ?? {})))
        if (!r.updated) { skip('event_state_changed'); continue }
        handledEventIds.add(eventId)
        report.publishedExisting.push({ candidateId: c.id, eventId, trustLevel: trust, filledFields: Object.keys(planned?.fields ?? {}) as FillColumn[] })
        step = 'approve'
        requireResult(await safe(() => store.markCandidateApproved(c.id)))
      }
    } catch (e) { error(step, message(e)) }
  }
  return report
}
