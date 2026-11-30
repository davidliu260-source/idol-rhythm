// ── Idol ──────────────────────────────────────────────────────────────────────

export type GroupOrSolo = 'group' | 'solo'
export type GenderType = 'male' | 'female' | 'mixed' | 'unknown'
export type IdolCategory = 'kpop' | 'cpop' | 'jpop' | 'idol' | 'other'

export interface Idol {
  id: string
  name: string
  koreanName: string
  type: GroupOrSolo
  gender?: GenderType
  category?: IdolCategory
  agency: string
  debut: string
  color: string
  gradient: string
  genres: string[]
  memberCount?: number
  following: boolean
  description: string
  avatarUrl?: string | null
  /** migration 074；欄位還不存在時是 undefined。前台一律經 listIdolSocialLinks 檢查後才顯示。 */
  instagramUrl?: string | null
  youtubeUrl?: string | null
  xUrl?: string | null
  officialSiteUrl?: string | null
}

// ── Event ─────────────────────────────────────────────────────────────────────

/**
 * 7 frontend-visible event categories.
 * Used for filtering tabs and badge colour.
 */
export type EventType =
  | 'concert'    // 演唱會、見面會、簽名會、頒獎典禮
  | 'ticketing'  // 開票售票
  | 'livestream' // 直播
  | 'streaming'  // 串流平台（Netflix、Disney+ 等）
  | 'media'      // 雜誌、採訪、音樂節目、綜藝
  | 'brand'      // 代言、品牌合作、快閃
  | 'official'   // 官方公告、專輯發行

/**
 * Fine-grained sub-classification within a main EventType.
 * Used to display a more specific badge label when present.
 */
export type EventSubType =
  | 'fanmeet'
  | 'fansign'
  | 'musicshow'
  | 'variety'
  | 'interview'
  | 'award'
  | 'release'
  | 'announcement'
  | 'magazine'
  | 'popup_store'
  | 'exhibition'
  | 'brand_event'

export type EventStatus = 'confirmed' | 'tentative' | 'cancelled' | 'postponed'

// ── Trust & Source ────────────────────────────────────────────────────────────

/**
 * Trust system:
 *  official — direct from artist / agency SNS or official website
 *  media    — confirmed by known media outlet or reputable fan account
 *  aggregator — 非官方整理站，前台可見但只能標「非官方整理」
 *  pending  — unverified; MUST NOT be rendered in any public-facing page
 */
export type TrustLevel = 'official' | 'media' | 'aggregator' | 'pending'

export type SourceType =
  | 'official_sns'
  | 'official_website'
  | 'media_outlet'
  | 'fan_account'
  | 'community'
  | 'unknown'

export interface EventSource {
  level: TrustLevel
  label: string
  url?: string
  type?: SourceType
}

// ── Event (main entity) ───────────────────────────────────────────────────────

export interface Event {
  id: string
  idolId: string
  idolName: string
  /**
   * Joined from idols.avatar_url at query time (not stored on events row).
   * NULL when the idol has no avatar uploaded yet.
   */
  idolAvatarUrl?: string | null
  /** Raw idols.color from the join. The UI resolves the display color. */
  idolColor?: string | null
  /**
   * Public display title. Supabase rows may prefer display_title_zh here while
   * keeping the source title in originalTitle.
   */
  title: string
  originalTitle?: string
  type: EventType
  subType?: EventSubType
  status: EventStatus
  date: string
  startDate?: string
  endDate?: string
  dateLabel?: string
  time?: string
  location?: string
  originalLocation?: string
  city?: string
  venueName?: string
  address?: string
  mapUrl?: string
  country: string
  countryFlag: string
  /** T35：ISO 兩碼（TW/HK/SG/MY…）；NULL／未套用 migration 073 時為 undefined。 */
  countryCode?: string
  /** T35：unknown／announced／tba；未套用 073 時為 undefined（視同 unknown）。 */
  timeStatus?: 'unknown' | 'announced' | 'tba'
  /** T35：未來的開賣時間（event_ticket_sales.starts_at），卡片徽章用；清單一次批次查詢帶入。 */
  ticketSaleStartsAt?: string[]
  source: EventSource
  description: string
  displaySummaryZh?: string
  /** MUST #10：來自 YG／SMTOWN 公告時的官方公告連結。有值時前台只顯示事實，不顯示正文或摘要。 */
  officialNoticeUrl?: string
  translationStatus?: 'none' | 'pending' | 'machine' | 'reviewed' | 'manual'
  isFavorited: boolean
  ticketUrl?: string
  streamUrl?: string
  publishedAt?: string
  updatedAt?: string
  tags: string[]
}

// ── Candidate pool (future admin / AI review pipeline) ────────────────────────

/**
 * Raw candidate data collected from sources before human/AI review.
 * Maps to the `event_candidates` table in the future Supabase schema.
 */
export interface EventCandidate {
  id: string
  rawTitle: string
  rawContent: string
  detectedIdolId?: string
  detectedEventType?: EventType
  detectedDatetime?: string
  sourceUrl?: string
  sourceName?: string
  sourceType?: SourceType
  /** Confidence score from AI classification (0.0–1.0) */
  aiConfidence?: number
  reviewStatus: 'pending' | 'approved' | 'rejected'
  reviewerNote?: string
  /** References Event.id after the candidate is approved and published */
  approvedEventId?: string
  createdAt: string
  updatedAt: string
}
