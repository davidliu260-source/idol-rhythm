import { officialHandle } from '@/lib/idolEmbeds'

/** 後台存檔時向 X 官方 oEmbed 確認貼文作者，最多等 5 秒。 */
export const X_OEMBED_TIMEOUT_MS = 5000
export const X_OEMBED_ENDPOINT = 'https://publish.x.com/oembed'

/**
 * 只在管理員按「新增」時呼叫一次（伺服器端，不帶任何使用者資料、不需要金鑰），用來確認貼文真的是官方帳號發的
 * （X 的網址帳號可以亂填，網址裡的帳號不算數）。
 * 只讀回傳的 author_url 做比對；**不存任何回傳內容**。
 */
export async function lookupXAuthorHandle(postUrl: string): Promise<{ handle: string | null } | { error: string }> {
  const endpoint = `${X_OEMBED_ENDPOINT}?url=${encodeURIComponent(postUrl)}&omit_script=1&dnt=true`
  let response: Response
  try {
    response = await fetch(endpoint, {
      cache: 'no-store',
      redirect: 'error',
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(X_OEMBED_TIMEOUT_MS),
    })
  } catch {
    return { error: '暫時無法向 X 確認這則貼文的作者，請稍後再試。' }
  }
  if (response.status === 403) return { error: '這則貼文不允許嵌入。' }
  if (response.status === 404 || response.status === 400) return { error: '找不到這則貼文（可能已刪除，或帳號設為不公開）。' }
  if (!response.ok) return { error: '暫時無法向 X 確認這則貼文的作者，請稍後再試。' }
  try {
    const body = (await response.json()) as { author_url?: unknown }
    return { handle: typeof body.author_url === 'string' ? officialHandle('x', body.author_url) : null }
  } catch {
    return { error: '暫時無法向 X 確認這則貼文的作者，請稍後再試。' }
  }
}
