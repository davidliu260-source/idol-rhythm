import Link from 'next/link'
import { Lock } from 'lucide-react'
import LoginForm from './LoginForm'
import AdminSignOutButton from './AdminSignOutButton'
import { getCurrentAdmin } from '@/lib/supabase/adminAuth'

export default async function AdminLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>
}) {
  // /auth/callback 登入失敗時會帶 ?error= 回來；只顯示固定中文，不顯示原文
  const { error } = await searchParams
  // 已登入但不是管理員（例如用一般 Google 帳號登入）：後台會把人送回這裡，要說明原因。
  // 權限判斷完全沿用 getCurrentAdmin()。
  const { user, isAdmin, diag } = await getCurrentAdmin()
  const signedInNotAdmin = !!user && !isAdmin
  // 管理員名單暫時查不到（不是「確定不是管理員」）時，換成較保守的說明
  const notAdminMessage = diag.adminError && diag.adminRowFound === false && !diag.adminError.startsWith('PGRST116')
    ? '暫時無法確認後台權限，請稍後重新整理；若一直出現，請改用管理員帳號登入。'
    : '這個帳號沒有後台權限，請改用管理員帳號登入。'

  return (
    <div className="flex flex-col pt-12 pb-6 px-4">
      {/* Header */}
      <div className="mb-6">
        <div className="flex items-center gap-2">
          <Lock className="h-5 w-5 text-violet-500" />
          <h1 className="text-xl font-bold text-text-base">管理員登入</h1>
        </div>
        <p className="text-xs text-muted mt-1">僅限已授權管理員使用</p>
      </div>

      {error && (
        <p className="mb-3 text-xs text-red-400 rounded-lg bg-red-500/10 border border-red-500/20 px-3 py-2">
          登入沒有完成，請再試一次。
        </p>
      )}

      {signedInNotAdmin && (
        <div className="mb-3 flex flex-col gap-1.5 rounded-lg bg-amber-500/10 border border-amber-500/25 px-3 py-2.5">
          <p className="text-xs text-amber-300">
            {notAdminMessage}
          </p>
          <AdminSignOutButton />
        </div>
      )}

      {/* Login card */}
      <div className="rounded-xl bg-card border border-card-border px-5 py-5">
        <LoginForm />
      </div>

      {/* Notes */}
      <div className="mt-4 flex flex-col gap-1.5">
        <p className="text-[10px] text-muted/50 text-center leading-snug">
          登入成功後，系統仍會驗證 admin_users 管理員身份。
        </p>
        <p className="text-[10px] text-muted/50 text-center leading-snug">
          忘記密碼？<Link href="/forgot-password" className="underline underline-offset-2">重設密碼</Link>，或直接用 Google 登入。
        </p>
        <p className="text-[10px] text-muted/40 text-center">
          不開放自行註冊。如需存取請聯繫系統管理員。
        </p>
      </div>
    </div>
  )
}
