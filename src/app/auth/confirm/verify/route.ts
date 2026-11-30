import { NextResponse, type NextRequest } from 'next/server'
import { getSupabaseServerClient } from '@/lib/supabase/serverClient'
import { safeNextPath } from '@/lib/safeNextPath'
import {
  authErrorPath,
  classifyAuthLinkError,
  defaultNextForOtpType,
  isPlausibleTokenHash,
  toEmailOtpType,
} from '@/lib/authLinkErrors'

/**
 * /auth/confirm 頁面的按鈕送到這裡（只收 POST）。
 *
 * 用 verifyOtp({ token_hash, type }) 驗證信件連結並登入。這一步不需要
 * code_verifier cookie，所以換瀏覽器開信也能用。只收 POST，信箱掃描器
 * 「偷看」連結（GET）不會把一次性連結用掉。
 *
 * 另外檢查 Origin 是本站，避免別的網站偷偷幫使用者送出這個表單。
 */
export async function POST(request: NextRequest) {
  const form = await request.formData().catch(() => null)
  const type = toEmailOtpType(stringOf(form?.get('type')))
  const tokenHash = stringOf(form?.get('token_hash'))
  const next = safeNextPath(stringOf(form?.get('next')), defaultNextForOtpType(type))

  if (!isSameOrigin(request)) {
    return redirect303(request, authErrorPath('unknown', next))
  }

  if (!type || !isPlausibleTokenHash(tokenHash)) {
    return redirect303(request, authErrorPath('missing', next))
  }

  const supabase = await getSupabaseServerClient()
  if (!supabase) {
    return redirect303(request, authErrorPath('unknown', next))
  }

  const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash })
  if (error) {
    const reason = classifyAuthLinkError(error.code, error.message)
    // 連不上 Supabase、5xx、429：連結其實還有效，顯示「請再試一次」而不是「已過期」
    const status = typeof error.status === 'number' ? error.status : 0
    const transient = status === 0 || status === 429 || status >= 500
    const finalReason = reason === 'unknown' ? (transient ? 'unknown' : 'expired') : reason
    return redirect303(request, authErrorPath(finalReason, next))
  }

  return redirect303(request, next)
}

/** 這個網址只收 POST；直接打開（GET）就回到確認頁，不驗證、不消耗連結。 */
export async function GET(request: NextRequest) {
  return redirect303(request, '/auth/confirm')
}

function stringOf(value: FormDataEntryValue | null | undefined): string | null {
  return typeof value === 'string' ? value : null
}

function isSameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get('origin')
  // 少數瀏覽器在同站表單送出時不帶 Origin，或隱私設定／App 內建瀏覽器送 "null"；這時改看 Sec-Fetch-Site
  if (!origin || origin === 'null') {
    const site = request.headers.get('sec-fetch-site')
    return site === null || site === 'same-origin'
  }
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host')
  try {
    return new URL(origin).host === host
  } catch {
    return false
  }
}

function redirect303(request: NextRequest, path: string) {
  return NextResponse.redirect(new URL(path, request.url), 303)
}
