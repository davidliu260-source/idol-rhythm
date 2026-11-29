/**
 * 登入／重設密碼流程裡的 `next`（登入後要回到哪一頁）只接受「本站相對路徑」。
 *
 * 擋掉的例子（全部改回 fallback）：
 *   - https://evil.com、javascript:alert(1)        → 不是 / 開頭
 *   - //evil.com、/\evil.com、/\\evil.com          → 瀏覽器會當成別的網域
 *   - 含空白、Tab、換行或其他控制字元                → URL 解析時會被吃掉，變成 //evil.com
 *   - 含反斜線 \（任何位置）                        → 部分瀏覽器當成 /
 *   - 任何位置含 //（例如 /.//evil.com、/a/..//evil.com）→ 正規化後會變成 //evil.com
 *   - 解析後網域跟本站不同                          → 最後一道保險
 *
 * 純函式、不依賴 Next 或瀏覽器，方便在 scripts/check-*.mjs 裡直接測。
 */
export const NEXT_PATH_MAX = 512

export function safeNextPath(raw: string | null | undefined, fallback = '/me'): string {
  if (typeof raw !== 'string') return fallback
  if (raw.length === 0 || raw.length > NEXT_PATH_MAX) return fallback
  if (!raw.startsWith('/')) return fallback
  if (raw.includes('//')) return fallback
  if (raw.includes('\\')) return fallback
  // 控制字元（含 Tab、換行）與空白
  if (/[\u0000-\u0020\u007f-\u009f]/.test(raw)) return fallback

  try {
    const base = 'https://same-origin.invalid'
    const resolved = new URL(raw, base)
    if (resolved.origin !== base) return fallback
    const result = `${resolved.pathname}${resolved.search}${resolved.hash}`
    // 正規化後再檢查一次：仍必須是單一 / 開頭、不含反斜線
    if (!result.startsWith('/') || result.startsWith('//') || result.includes('\\')) return fallback
    return result
  } catch {
    return fallback
  }
}

/** 後台頁（/admin 或 /admin/...）。登入失敗時要回後台登入頁而不是前台登入頁。 */
export function isAdminPath(path: string): boolean {
  return path === '/admin' || path.startsWith('/admin/') || path.startsWith('/admin?')
}
