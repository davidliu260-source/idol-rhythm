'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import type { AuthLinkErrorReason } from '@/lib/authLinkErrors'
import { classifyAuthLinkError } from '@/lib/authLinkErrors'

const MESSAGES: Record<AuthLinkErrorReason, string> = {
  expired:
    '這個連結已經用過或過期了。常見原因：連結只能用一次、超過 1 小時、你後來又申請了新的一封（舊的就會失效），或是信箱的安全掃描先打開過連結。',
  other_browser:
    '這個連結要在「申請的那個瀏覽器」打開才有效。你可能是在手機、Outlook 或其他 App 裡開的。請在同一個瀏覽器重新申請並開信，或重新寄送一封。',
  missing: '這個連結少了必要的資訊，可能被截斷，或已經失效。',
  unknown: '登入沒有完成，請重新試一次。',
}

export default function AuthErrorDetails({
  reason: initialReason,
  isRecovery,
  loginHref,
}: {
  reason: AuthLinkErrorReason
  isRecovery: boolean
  loginHref: string
}) {
  const [reason, setReason] = useState<AuthLinkErrorReason>(initialReason)

  useEffect(() => {
    if (initialReason !== 'missing') return
    const hash = window.location.hash.startsWith('#') ? window.location.hash.slice(1) : ''
    if (!hash) return
    const params = new URLSearchParams(hash)
    const fromHash = classifyAuthLinkError(
      params.get('error_code'),
      params.get('error_description'),
      params.get('error'),
    )
    if (fromHash !== 'missing') setReason(fromHash === 'unknown' ? 'missing' : fromHash)
  }, [initialReason])

  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-[22px] border border-amber-400/25 bg-amber-500/10 px-4 py-3">
        <p className="text-xs leading-6 text-amber-100">{MESSAGES[reason]}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Link
          href="/forgot-password"
          className="inline-flex items-center rounded-full border border-[#ff6cb7]/24 bg-[#ff4ca1]/14 px-4 py-2 text-sm font-semibold text-[#ff9ed3]"
        >
          {isRecovery ? '重新寄送重設密碼信' : '重新寄送（忘記密碼）'}
        </Link>
        <Link
          href={loginHref}
          className="inline-flex items-center rounded-full border border-white/10 bg-white/[0.06] px-4 py-2 text-sm font-semibold text-white"
        >
          回到登入頁（也可以用 Google 登入）
        </Link>
      </div>
      <p className="text-[11px] leading-6 text-white/45">
        小提醒：重新寄送後，請只點「最新那一封」信裡的連結。
      </p>
    </div>
  )
}
