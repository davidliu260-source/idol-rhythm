/**
 * 把 Supabase 登入／重設密碼連結的錯誤，歸成幾種「看得懂的原因」。
 * 純函式，方便在 scripts/check-*.mjs 直接測。
 */
export type AuthLinkErrorReason = 'expired' | 'other_browser' | 'missing' | 'unknown'

export const AUTH_LINK_ERROR_REASONS: readonly AuthLinkErrorReason[] = [
  'expired',
  'other_browser',
  'missing',
  'unknown',
]

export function toAuthLinkErrorReason(value: string | null | undefined): AuthLinkErrorReason {
  return (AUTH_LINK_ERROR_REASONS as readonly string[]).includes(value ?? '')
    ? (value as AuthLinkErrorReason)
    : 'unknown'
}

/** 依 Supabase 回的 error_code / error / error_description / 錯誤訊息判斷原因。 */
export function classifyAuthLinkError(
  ...parts: Array<string | null | undefined>
): AuthLinkErrorReason {
  const text = parts.filter(Boolean).join(' ').toLowerCase()
  if (!text) return 'missing'
  // 先判斷「換了瀏覽器／找不到 code_verifier」（含 flow state has expired），再判斷信件連結過期
  if (
    text.includes('code verifier') ||
    text.includes('code_verifier') ||
    text.includes('flow state') ||
    text.includes('flow_state') ||
    text.includes('code challenge') ||
    text.includes('bad_code_verifier')
  ) {
    return 'other_browser'
  }
  if (
    text.includes('otp_expired') ||
    text.includes('invalid or has expired') ||
    text.includes('token has expired') ||
    text.includes('link has expired') ||
    text.includes('already been used')
  ) {
    return 'expired'
  }
  return 'unknown'
}

/** /auth/confirm 允許的 verifyOtp type；其他值一律拒絕。 */
export const EMAIL_OTP_TYPES = ['recovery', 'email', 'signup', 'magiclink', 'invite', 'email_change'] as const
export type EmailOtpTypeValue = (typeof EMAIL_OTP_TYPES)[number]

export function toEmailOtpType(value: string | null | undefined): EmailOtpTypeValue | null {
  return (EMAIL_OTP_TYPES as readonly string[]).includes(value ?? '') ? (value as EmailOtpTypeValue) : null
}

/** 重設密碼連結沒帶 next 時預設去設定新密碼頁；其他類型預設去 /me。 */
export function defaultNextForOtpType(type: EmailOtpTypeValue | null): string {
  return type === 'recovery' ? '/reset-password' : '/me'
}

/** token_hash 只會是英數與 - _ 這類字元；長度設上限，避免奇怪輸入。 */
export function isPlausibleTokenHash(value: string | null | undefined): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{8,256}$/.test(value)
}

/** 錯誤頁網址：/auth/error?reason=...&next=... */
export function authErrorPath(reason: AuthLinkErrorReason, next: string): string {
  return `/auth/error?reason=${reason}&next=${encodeURIComponent(next)}`
}
