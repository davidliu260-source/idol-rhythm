import { cache } from 'react'
import { redirect } from 'next/navigation'
import { getCurrentAdmin, type AdminAuthResult } from './adminAuth'

/** 同一請求裡 layout 與 page 都守門時，只查一次身分，不改 getCurrentAdmin 本身。 */
const getCurrentAdminOnce = cache(getCurrentAdmin)

/**
 * 後台頁面守門：未登入或不是有效管理員，一律送到 /admin/login。
 * 權限判斷完全交給既有的 getCurrentAdmin()，這裡不加任何額外規則。
 * /admin/login 本身不要呼叫這個函式，以免登入頁被轉走。
 */
export async function requireAdminPage(): Promise<AdminAuthResult> {
  const result = await getCurrentAdminOnce()
  if (!result.isAdmin) {
    redirect('/admin/login')
  }
  return result
}
