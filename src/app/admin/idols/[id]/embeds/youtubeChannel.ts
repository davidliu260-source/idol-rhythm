import { youtubeChannelKey } from '@/lib/idolEmbeds'

/** 後台存檔時向 YouTube 官方 oEmbed 確認影片頻道，最多等 5 秒。 */
export const YOUTUBE_OEMBED_TIMEOUT_MS = 5000
export const YOUTUBE_OEMBED_ENDPOINT = 'https://www.youtube.com/oembed'

/**
 * 只在管理員按「新增」時呼叫一次（伺服器端，不帶任何使用者資料），用來確認影片是不是官方頻道發的。
 * 只讀回傳的 author_url 做比對；**不存任何回傳內容**（標題、縮圖都不用）。
 */
export async function lookupYoutubeChannelKey(
  videoUrl: string,
): Promise<{ key: string | null } | { error: string }> {
  const endpoint = `${YOUTUBE_OEMBED_ENDPOINT}?format=json&url=${encodeURIComponent(videoUrl)}`
  let response: Response
  try {
    response = await fetch(endpoint, {
      cache: 'no-store',
      redirect: 'error',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(YOUTUBE_OEMBED_TIMEOUT_MS),
    })
  } catch {
    return { error: '暫時無法向 YouTube 確認這支影片的頻道，請稍後再試。' }
  }
  if (response.status === 401 || response.status === 403) return { error: '這支影片不允許嵌入（頻道關閉了嵌入功能）。' }
  if (response.status === 404 || response.status === 400) return { error: '找不到這支影片（可能是私人、未公開或已刪除）。' }
  if (!response.ok) return { error: '暫時無法向 YouTube 確認這支影片的頻道，請稍後再試。' }
  try {
    const body = (await response.json()) as { author_url?: unknown }
    return { key: typeof body.author_url === 'string' ? youtubeChannelKey(body.author_url) : null }
  } catch {
    return { error: '暫時無法向 YouTube 確認這支影片的頻道，請稍後再試。' }
  }
}
