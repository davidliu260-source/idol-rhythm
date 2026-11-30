import { NextResponse, type NextRequest } from 'next/server'
import { getSupabaseServerClient } from '@/lib/supabase/serverClient'
import { safeNextPath, isAdminPath } from '@/lib/safeNextPath'
import { authErrorPath, classifyAuthLinkError } from '@/lib/authLinkErrors'

/**
 * Auth callback（PKCE）。
 *
 * 用在：
 *   - 前台與後台的「使用 Google 登入」（signInWithOAuth）
 *   - 魔法連結、註冊確認信
 *   - 舊版重設密碼信（信件範本用 {{ .ConfirmationURL }} 時）
 *
 * Supabase 會帶 `code` 回來，我們用 exchangeCodeForSession 換成登入狀態，
 * @supabase/ssr 會把登入 cookie 寫進回應。這一步需要「申請時那個瀏覽器」裡的
 * code_verifier cookie；換了瀏覽器（例如在 Outlook 內建瀏覽器開信）就會失敗。
 * 新版重設密碼信改走 /auth/confirm（token_hash），不受這個限制。
 *
 * Query params:
 *   - code: PKCE code
 *   - token_hash + type: 若信件範本誤指到這裡，轉交 /auth/confirm 處理
 *   - next: 成功後要去的本站相對路徑（safeNextPath 檢查，防止導去外站）
 *   - error / error_code / error_description: Supabase 回報的錯誤
 */
export async function GET(request: NextRequest) {
  const url = new URL(request.url)
  const code = url.searchParams.get('code')
  const next = safeNextPath(url.searchParams.get('next'))

  // Supabase 帶錯誤回來（例如連結已用過或過期 → otp_expired）
  const errorCode = url.searchParams.get('error_code')
  const errorDesc = url.searchParams.get('error_description')
  const errorName = url.searchParams.get('error')
  if (errorCode || errorDesc || errorName) {
    return redirectToError(request, next, classifyAuthLinkError(errorCode, errorDesc, errorName), errorDesc ?? errorName)
  }

  // 新版信件範本的 token_hash 誤指到 callback：轉交 /auth/confirm（需要按按鈕才會用掉連結）
  if (!code && url.searchParams.get('token_hash')) {
    const confirm = new URL('/auth/confirm', request.url)
    confirm.searchParams.set('token_hash', url.searchParams.get('token_hash') ?? '')
    confirm.searchParams.set('type', url.searchParams.get('type') ?? '')
    // 原網址有 next 才轉帶；沒有就讓 /auth/confirm 依 type 決定（重設密碼預設去 /reset-password）
    if (url.searchParams.get('next')) confirm.searchParams.set('next', next)
    return NextResponse.redirect(confirm)
  }

  if (!code) {
    // 沒有 code：常見於錯誤放在網址 # 後面（伺服器看不到），交給錯誤頁在瀏覽器讀
    return NextResponse.redirect(new URL(authErrorPath('missing', next), request.url))
  }

  const supabase = await getSupabaseServerClient()
  if (!supabase) {
    return redirectToLogin(request, next, 'Supabase 未設定')
  }

  const { error } = await supabase.auth.exchangeCodeForSession(code)
  if (error) {
    return redirectToError(request, next, classifyAuthLinkError(error.code, error.message), error.message)
  }

  return NextResponse.redirect(new URL(next, request.url))
}

function redirectToLogin(request: NextRequest, next: string, message: string) {
  const loginPath = isAdminPath(next) ? '/admin/login' : '/login'
  return NextResponse.redirect(
    new URL(`${loginPath}?error=${encodeURIComponent(message)}`, request.url),
  )
}

function redirectToError(
  request: NextRequest,
  next: string,
  reason: ReturnType<typeof classifyAuthLinkError>,
  rawMessage: string | null,
) {
  // Google 登入被取消等「不是連結問題」的錯誤，照舊回登入頁顯示
  if (reason === 'unknown' && next !== '/reset-password') {
    return redirectToLogin(request, next, rawMessage ?? '登入失敗')
  }
  return NextResponse.redirect(new URL(authErrorPath(reason, next), request.url))
}
