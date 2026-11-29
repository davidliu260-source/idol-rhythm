'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Loader2 } from 'lucide-react'
import { getBrowserSupabaseClient } from '@/lib/supabase/browserClient'

export default function LoginForm() {
  const router = useRouter()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [oauthLoading, setOauthLoading] = useState(false)

  // 使用 Google 登入：跟前台 /login 同一個做法、同一個 /auth/callback，
  // 登入後回到 /admin；是不是管理員仍由 /admin 的 getCurrentAdmin() 判斷。
  async function handleGoogleSignIn() {
    setError(null)
    setOauthLoading(true)

    const supabase = getBrowserSupabaseClient()
    if (!supabase) {
      setError('Supabase 連線未設定，請確認環境變數。')
      setOauthLoading(false)
      return
    }

    const { error: oauthError } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent('/admin')}`,
      },
    })

    if (oauthError) {
      setError('Google 登入沒有完成，請再試一次。')
      setOauthLoading(false)
    }
    // 成功時瀏覽器會直接跳去 Google，不需要在這裡做事
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setLoading(true)

    const supabase = getBrowserSupabaseClient()
    if (!supabase) {
      setError('Supabase 連線未設定，請確認環境變數。')
      setLoading(false)
      return
    }

    const { error: authError } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    })

    if (authError) {
      // Don't expose the exact Supabase error message to the user
      setError('登入失敗，請確認帳號與密碼是否正確。')
      setLoading(false)
      return
    }

    // Auth succeeded — navigate to /admin.
    // The Server Component will call getCurrentAdmin() to verify admin_users.
    // A non-admin Auth user will see the guard notice, not the dashboard.
    router.push('/admin')
    router.refresh()
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      {/* Google 登入 */}
      <button
        type="button"
        onClick={handleGoogleSignIn}
        disabled={oauthLoading || loading}
        className="flex items-center justify-center gap-2 rounded-xl border border-card-border bg-bg px-4 py-3 text-sm font-semibold text-text-base disabled:opacity-60 transition-opacity"
      >
        {oauthLoading && <Loader2 className="h-4 w-4 animate-spin" />}
        {oauthLoading ? '前往 Google…' : '使用 Google 登入'}
      </button>

      <div className="flex items-center gap-3 text-[11px] text-muted/60">
        <span className="h-px flex-1 bg-card-border" />
        或用電子郵件與密碼
        <span className="h-px flex-1 bg-card-border" />
      </div>

      {/* Email */}
      <div className="flex flex-col gap-1.5">
        <label htmlFor="email" className="text-xs font-medium text-muted">
          電子郵件
        </label>
        <input
          id="email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="admin@example.com"
          className="rounded-xl border border-card-border bg-bg px-3 py-2.5 text-sm text-text-base placeholder:text-muted/40 focus:outline-none focus:border-violet-500/60 transition-colors"
        />
      </div>

      {/* Password */}
      <div className="flex flex-col gap-1.5">
        <label htmlFor="password" className="text-xs font-medium text-muted">
          密碼
        </label>
        <input
          id="password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="••••••••"
          className="rounded-xl border border-card-border bg-bg px-3 py-2.5 text-sm text-text-base placeholder:text-muted/40 focus:outline-none focus:border-violet-500/60 transition-colors"
        />
      </div>

      {/* Error message */}
      {error && (
        <p className="text-xs text-red-400 rounded-lg bg-red-500/10 border border-red-500/20 px-3 py-2">
          {error}
        </p>
      )}

      {/* Submit */}
      <button
        type="submit"
        disabled={loading || oauthLoading}
        className="mt-1 flex items-center justify-center gap-2 rounded-xl bg-violet-500 px-4 py-3 text-sm font-semibold text-white disabled:opacity-60 transition-opacity"
      >
        {loading && <Loader2 className="h-4 w-4 animate-spin" />}
        {loading ? '登入中…' : '登入後台'}
      </button>
    </form>
  )
}
