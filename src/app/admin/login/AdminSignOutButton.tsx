'use client'

import { useState } from 'react'
import { getBrowserSupabaseClient } from '@/lib/supabase/browserClient'

/** 已登入但不是管理員時，讓使用者登出、改用管理員帳號登入。 */
export default function AdminSignOutButton() {
  const [submitting, setSubmitting] = useState(false)

  async function handleSignOut() {
    setSubmitting(true)
    const supabase = getBrowserSupabaseClient()
    if (supabase) {
      await supabase.auth.signOut({ scope: 'local' }) // 只登出這個瀏覽器
    }
    window.location.href = '/admin/login'
  }

  return (
    <button
      type="button"
      onClick={handleSignOut}
      disabled={submitting}
      className="self-start text-xs font-semibold text-amber-300 underline underline-offset-2 disabled:opacity-60"
    >
      {submitting ? '登出中…' : '登出，改用管理員帳號登入'}
    </button>
  )
}
