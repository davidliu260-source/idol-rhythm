/**
 * Public idol page href from Event.idolId.
 *
 * rowToEvent stores idols.slug as idolId, and falls back to the UUID
 * idol_id when the join has no slug. The public page is /idols/[slug],
 * so a UUID must not be turned into a link.
 *
 * Published event queries inner-join idols without filtering is_active,
 * while getIdolBySlug only returns active idols. This helper cannot see
 * that flag, so a deactivated idol's slug would still produce a href that
 * 404s. If that case shows up in published events, pass is_active through
 * in a later change rather than widening this helper's contract.
 */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function getIdolPageHref(idolId: string | null | undefined): string | undefined {
  const slug = idolId?.trim()
  if (!slug || UUID_RE.test(slug)) return undefined
  return `/idols/${encodeURIComponent(slug)}`
}
