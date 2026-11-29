/** 權限不足時給使用者看的文句：不帶資料表名稱或資料庫原文。 */
export const ADMIN_PERMISSION_DENIED_MESSAGE = '沒有權限'

export function isAdminPermissionError(
  error: { code?: string | null; message?: string | null } | null | undefined,
): boolean {
  if (!error) return false
  const code = String(error.code ?? '')
  const message = String(error.message ?? '')
  return (
    code === '42501' ||
    code === 'PGRST301' ||
    /permission denied/i.test(message) ||
    /row[ -]?level security/i.test(message)
  )
}

/** 查詢失敗時的後台錯誤文案。權限錯誤只回「沒有權限」，不帶表名。 */
export function formatAdminQueryError(
  error: { code?: string | null; message?: string | null } | null | undefined,
  prefix: string,
): string {
  if (isAdminPermissionError(error)) {
    // 畫面只給「沒有權限」；原始錯誤只寫進伺服器 log，方便查 GRANT／RLS。
    console.error('[admin] permission denied', error?.code ?? '', error?.message ?? '')
    return ADMIN_PERMISSION_DENIED_MESSAGE
  }
  const code = error?.code ? `[${error.code}] ` : ''
  const message = error?.message ?? '未知錯誤'
  return `${prefix}：${code}${message}`
}
