/**
 * 藝人成員資料（藝人主頁豐富化 PR 5，migration 076）。
 * 只放官方公開的舞台資訊：藝名、原文名、擔當、生日、國籍。沒有任何照片欄位：
 * 頭像一律用團體色＋藝名第一個字（自製）。規則和 076 的 CHECK 一致（check-idol-members.mjs 核對）。
 */

export const MEMBER_TEXT_MAX = 60
export const MEMBER_SOURCE_URL_MAX = 300
export const MEMBER_BIRTH_MIN = '1940-01-01'
export const MEMBER_BIRTH_MAX = '2030-12-31'
export const MEMBER_SORT_MAX = 999
export const NATIONALITY_PATTERN = /^[A-Z]{2}$/
export const SOURCE_URL_PATTERN = /^https:\/\/[A-Za-z0-9.-]+\.[A-Za-z]{2,}(\/[^\s<>"']*)?$/
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/

export interface IdolMember {
  id: string
  stageName: string
  nativeName: string | null
  position: string | null
  /** YYYY-MM-DD */
  birthDate: string | null
  /** ISO 3166 兩碼，例 KR */
  nationality: string | null
  sortOrder: number
}

export interface IdolMemberRow {
  id?: unknown
  stage_name?: unknown
  native_name?: unknown
  position?: unknown
  birth_date?: unknown
  nationality?: unknown
  sort_order?: unknown
}

function cleanText(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed && trimmed.length <= MEMBER_TEXT_MAX ? trimmed : null
}

function isValidDate(value: string): boolean {
  const match = value.match(DATE_PATTERN)
  if (!match) return false
  const [, y, m, d] = match.map(Number)
  const date = new Date(Date.UTC(y, m - 1, d))
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d &&
    value >= MEMBER_BIRTH_MIN && value <= MEMBER_BIRTH_MAX
}

/** 資料庫列 → 前台用。藝名不合格的列略過；其他欄位不合格當成沒有。 */
export function rowToIdolMember(row: IdolMemberRow): IdolMember | null {
  const stageName = cleanText(row.stage_name)
  if (typeof row.id !== 'string' || !stageName) return null
  const birth = typeof row.birth_date === 'string' && isValidDate(row.birth_date) ? row.birth_date : null
  const nationality = typeof row.nationality === 'string' && NATIONALITY_PATTERN.test(row.nationality) ? row.nationality : null
  const sortOrder = typeof row.sort_order === 'number' && Number.isInteger(row.sort_order) ? row.sort_order : 0
  return {
    id: row.id,
    stageName,
    nativeName: cleanText(row.native_name),
    position: cleanText(row.position),
    birthDate: birth,
    nationality,
    sortOrder,
  }
}

export function sortIdolMembers(members: IdolMember[]): IdolMember[] {
  return [...members].sort((a, b) => a.sortOrder - b.sortOrder || a.stageName.localeCompare(b.stageName, 'en'))
}

/** 頭像字母：藝名第一個字（英文轉大寫）。 */
export function memberInitial(stageName: string): string {
  const first = Array.from(stageName.trim())[0] ?? '?'
  return first.toLocaleUpperCase('en')
}

/** 「1995 年 9 月 22 日」 */
export function formatMemberBirthDate(value: string | null): string | null {
  if (!value || !isValidDate(value)) return null
  const [y, m, d] = value.split('-').map(Number)
  return `${y} 年 ${m} 月 ${d} 日`
}

const REGION_NAMES: Record<string, string> = {
  KR: '韓國', JP: '日本', TW: '台灣', CN: '中國', HK: '香港', MO: '澳門', TH: '泰國', VN: '越南',
  ID: '印尼', PH: '菲律賓', MY: '馬來西亞', SG: '新加坡', US: '美國', CA: '加拿大', AU: '澳洲', NZ: '紐西蘭', GB: '英國',
}

/** 國籍代碼 → 中文（常見的寫死；其他用 Intl，沒有就回代碼本身）。 */
export function formatNationality(code: string | null): string | null {
  if (!code || !NATIONALITY_PATTERN.test(code)) return null
  if (REGION_NAMES[code]) return REGION_NAMES[code]
  try {
    return new Intl.DisplayNames(['zh-TW'], { type: 'region' }).of(code) ?? code
  } catch {
    return code
  }
}

/** 「成員」人數：有填在籍成員就用表裡的人數；solo 或沒填就沿用 idols.member_count（不改 member_count）。 */
export function resolveMemberCount(idol: { type?: string | null; memberCount?: number | null }, members: IdolMember[]): number | null {
  if (idol.type !== 'solo' && members.length > 0) return members.length
  return idol.memberCount ?? null
}

// ── 後台輸入檢查 ───────────────────────────────────────────────────────────────

export interface IdolMemberInput {
  stageName?: unknown
  nativeName?: unknown
  position?: unknown
  birthDate?: unknown
  nationality?: unknown
  sortOrder?: unknown
  isActive?: unknown
  sourceUrl?: unknown
}

export interface IdolMemberValues {
  stage_name: string
  native_name: string | null
  position: string | null
  birth_date: string | null
  nationality: string | null
  sort_order: number
  is_active: boolean
  source_url: string | null
}

function optionalText(value: unknown, label: string): { value: string | null } | { error: string } {
  if (value == null) return { value: null }
  if (typeof value !== 'string') return { error: `${label}格式不對` }
  const trimmed = value.trim()
  if (!trimmed) return { value: null }
  if (trimmed.length > MEMBER_TEXT_MAX) return { error: `${label}最多 ${MEMBER_TEXT_MAX} 字` }
  return { value: trimmed }
}

/** 後台表單 → 要存的值（和 076 的 CHECK 同一套規則）。 */
export function normalizeIdolMemberInput(input: IdolMemberInput | null | undefined): { value: IdolMemberValues } | { error: string } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { error: '資料格式不對' }
  const stage = optionalText(input.stageName, '藝名')
  if ('error' in stage) return stage
  if (!stage.value) return { error: '藝名必填' }
  const native = optionalText(input.nativeName, '原文名')
  if ('error' in native) return native
  const position = optionalText(input.position, '擔當')
  if ('error' in position) return position

  let birth: string | null = null
  if (input.birthDate != null && input.birthDate !== '') {
    if (typeof input.birthDate !== 'string' || !isValidDate(input.birthDate.trim())) {
      return { error: `生日格式不對（YYYY-MM-DD，${MEMBER_BIRTH_MIN} 到 ${MEMBER_BIRTH_MAX}）` }
    }
    birth = input.birthDate.trim()
  }

  let nationality: string | null = null
  if (input.nationality != null && input.nationality !== '') {
    if (typeof input.nationality !== 'string') return { error: '國籍格式不對' }
    const code = input.nationality.trim().toUpperCase()
    if (code && !NATIONALITY_PATTERN.test(code)) return { error: '國籍請填兩碼國家代碼，例如 KR、JP、TW' }
    nationality = code || null
  }

  let sortOrder = 0
  if (input.sortOrder != null && input.sortOrder !== '') {
    const n = typeof input.sortOrder === 'number' ? input.sortOrder : Number(String(input.sortOrder).trim())
    if (!Number.isInteger(n) || n < 0 || n > MEMBER_SORT_MAX) return { error: `順序請填 0 到 ${MEMBER_SORT_MAX} 的整數` }
    sortOrder = n
  }

  if (input.isActive != null && typeof input.isActive !== 'boolean') return { error: '在籍狀態格式不對' }

  let sourceUrl: string | null = null
  if (input.sourceUrl != null && input.sourceUrl !== '') {
    if (typeof input.sourceUrl !== 'string') return { error: '來源網址格式不對' }
    const url = input.sourceUrl.trim()
    if (url && (url.length > MEMBER_SOURCE_URL_MAX || !SOURCE_URL_PATTERN.test(url))) {
      return { error: '來源網址請貼 https 開頭的官方網址' }
    }
    sourceUrl = url || null
  }

  return {
    value: {
      stage_name: stage.value,
      native_name: native.value,
      position: position.value,
      birth_date: birth,
      nationality,
      sort_order: sortOrder,
      is_active: input.isActive ?? true,
      source_url: sourceUrl,
    },
  }
}

/** 076 還沒貼（表不存在）：前台整塊不顯示、後台顯示「請先貼 076」。其他錯誤（含權限 42501）不算。 */
export function isMissingMembersTableError(error: { code?: string | null; message?: string | null } | null | undefined): boolean {
  if (!error) return false
  if (error.code) return ['42P01', 'PGRST205', 'PGRST200'].includes(error.code)
  return /idol_members/.test(error.message ?? '') && /does not exist|Could not find/i.test(error.message ?? '')
}
