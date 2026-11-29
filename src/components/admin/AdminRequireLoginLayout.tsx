import { requireAdminPage } from '@/lib/supabase/requireAdminPage'

/** 包住 /admin 底下除登入頁以外的路由：不是管理員就轉到 /admin/login。 */
export default async function AdminRequireLoginLayout({
  children,
}: {
  children: React.ReactNode
}) {
  await requireAdminPage()
  return children
}
