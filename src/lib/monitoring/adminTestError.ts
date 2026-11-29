/**
 * 管理員手動送出的測試錯誤：共用文案。
 * 每次送出會在固定前綴後面加上時間，避免 Sentry 的 Dedupe 把第二次按丟掉。
 */
export const TEST_ERROR_MESSAGE_CLIENT = '星動時刻 測試錯誤（管理員手動送出・前端）'
export const TEST_ERROR_MESSAGE_SERVER = '星動時刻 測試錯誤（管理員手動送出・伺服器）'
export const DSN_DISABLED_MESSAGE = '錯誤監控未啟用（沒設 DSN）'
export const MONITORING_NOT_READY_MESSAGE = '有設 DSN，但錯誤監控尚未初始化'
export const FLUSH_UNCONFIRMED_MESSAGE = '已排入、但 2 秒內未確認送出'
export const SENT_MESSAGE = '已交給 Sentry，請用編號到 Sentry 查'

/** 固定前綴 + 時間，讓每次事件的 message 不同，但仍能用前綴在 Sentry 搜尋。 */
export function buildAdminTestErrorMessage(prefix: string, at: number = Date.now()): string {
  return `${prefix} ${at}`
}
