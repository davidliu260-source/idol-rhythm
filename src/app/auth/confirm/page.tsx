export const dynamic = 'force-dynamic'

export const metadata = { robots: { index: false, follow: false } }

import Link from 'next/link'
import { KeyRound, MailCheck } from 'lucide-react'
import AuthPageLayout from '@/components/AuthPageLayout'
import { safeNextPath } from '@/lib/safeNextPath'
import { defaultNextForOtpType, isPlausibleTokenHash, toEmailOtpType } from '@/lib/authLinkErrors'

/**
 * 新版信件連結的落地頁：/auth/confirm?token_hash=...&type=recovery&next=/reset-password
 *
 * 為什麼要多按一個按鈕：信箱（例如 Outlook 的安全連結掃描）會先「偷看」信裡的連結。
 * 如果打開網址就直接用掉一次性連結，等本人點的時候就會變成「連結已失效」。
 * 這一頁打開時什麼都不做，本人按下按鈕（送出表單）才會真的驗證、登入。
 *
 * 驗證走 verifyOtp(token_hash)，不需要申請時那個瀏覽器的 cookie，
 * 所以在手機、Outlook 內建瀏覽器、另一台電腦開都可以。
 */
export default async function AuthConfirmPage({
  searchParams,
}: {
  searchParams: Promise<{ token_hash?: string; type?: string; next?: string }>
}) {
  const params = await searchParams
  const type = toEmailOtpType(params.type)
  const tokenHash = isPlausibleTokenHash(params.token_hash) ? params.token_hash : null
  const next = safeNextPath(params.next, defaultNextForOtpType(type))
  const isRecovery = type === 'recovery'

  if (!type || !tokenHash) {
    return (
      <AuthPageLayout
        backHref="/login"
        backLabel="返回登入"
        eyebrow="星動時刻"
        title="連結不完整"
        description="這個連結少了必要的資訊，可能是複製時被截斷了。請回到信件重新點一次，或重新申請一封。"
        icon={<KeyRound className="h-5 w-5" />}
      >
        <div className="flex flex-wrap gap-2">
          <Link
            href="/forgot-password"
            className="inline-flex items-center rounded-full border border-[#ff6cb7]/24 bg-[#ff4ca1]/14 px-4 py-2 text-sm font-semibold text-[#ff9ed3]"
          >
            重新寄送重設密碼信
          </Link>
          <Link
            href="/login"
            className="inline-flex items-center rounded-full border border-white/10 bg-white/[0.06] px-4 py-2 text-sm font-semibold text-white"
          >
            回到登入頁
          </Link>
        </div>
      </AuthPageLayout>
    )
  }

  return (
    <AuthPageLayout
      backHref="/login"
      backLabel="返回登入"
      eyebrow="星動時刻"
      title={isRecovery ? '重設密碼' : '確認登入'}
      description={
        isRecovery
          ? '按下面的按鈕，就會帶你到設定新密碼的頁面。'
          : '按下面的按鈕完成確認並登入。'
      }
      icon={isRecovery ? <KeyRound className="h-5 w-5" /> : <MailCheck className="h-5 w-5" />}
    >
      <form method="post" action="/auth/confirm/verify" className="flex flex-col gap-3">
        <input type="hidden" name="token_hash" value={tokenHash} />
        <input type="hidden" name="type" value={type} />
        <input type="hidden" name="next" value={next} />
        <button
          type="submit"
          className="flex items-center justify-center gap-2 rounded-[20px] bg-[#ff4ca1] px-4 py-3.5 text-sm font-semibold text-white"
        >
          {isRecovery ? '繼續設定新密碼' : '確認並登入'}
        </button>
        <p className="text-[11px] leading-6 text-white/50">
          這個連結只能用一次。如果按了之後顯示失效，請重新申請一封新的信。
        </p>
      </form>
    </AuthPageLayout>
  )
}
