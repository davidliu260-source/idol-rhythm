export const dynamic = 'force-dynamic'

export const metadata = { robots: { index: false, follow: false } }

import { AlertTriangle } from 'lucide-react'
import AuthPageLayout from '@/components/AuthPageLayout'
import { safeNextPath, isAdminPath } from '@/lib/safeNextPath'
import { toAuthLinkErrorReason } from '@/lib/authLinkErrors'
import AuthErrorDetails from './AuthErrorDetails'

/**
 * 登入／重設密碼連結失敗時的說明頁（中文、附「重新寄送」）。
 * 原因先看網址上的 reason；如果是 missing，再由瀏覽器讀網址 # 後面的
 * Supabase 錯誤（伺服器看不到 # 後面）判斷是不是連結過期。
 */
export default async function AuthErrorPage({
  searchParams,
}: {
  searchParams: Promise<{ reason?: string; next?: string }>
}) {
  const params = await searchParams
  const reason = toAuthLinkErrorReason(params.reason)
  const next = safeNextPath(params.next)
  const isRecovery = next === '/reset-password'
  const loginHref = isAdminPath(next) ? '/admin/login' : '/login'

  return (
    <AuthPageLayout
      backHref={loginHref}
      backLabel="返回登入"
      eyebrow="星動時刻"
      title={isRecovery ? '重設密碼連結無法使用' : '登入連結無法使用'}
      description="別擔心，帳號沒有問題。照下面的說明重新來一次就可以。"
      icon={<AlertTriangle className="h-5 w-5" />}
    >
      <AuthErrorDetails reason={reason} isRecovery={isRecovery} loginHref={loginHref} />
    </AuthPageLayout>
  )
}
