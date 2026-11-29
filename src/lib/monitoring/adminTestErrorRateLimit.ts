/**
 * 管理員測試錯誤的輕量頻率限制（只在伺服器路由使用，不要從前端引入）。
 */
export const ADMIN_TEST_ERROR_WINDOW_MS = 60_000
export const ADMIN_TEST_ERROR_MAX_PER_WINDOW = 5

const hits = new Map<string, number[]>()

/** 同一個管理員在視窗內超過次數就拒絕；回傳 true 代表放行並記下一筆。 */
export function allowAdminTestError(
  userId: string,
  now: number,
  windowMs = ADMIN_TEST_ERROR_WINDOW_MS,
  max = ADMIN_TEST_ERROR_MAX_PER_WINDOW,
): boolean {
  const recent = (hits.get(userId) ?? []).filter((t) => now - t < windowMs)
  if (recent.length >= max) {
    hits.set(userId, recent)
    return false
  }
  recent.push(now)
  hits.set(userId, recent)
  return true
}

/** 僅供檢查腳本重置記憶體狀態。 */
export function resetAdminTestErrorRateLimit() {
  hits.clear()
}
