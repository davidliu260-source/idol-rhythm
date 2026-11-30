import { shareImage } from './_share/image'
import { SITE_NAME, SITE_SCOPE_PHRASE } from '@/lib/seo/metadata'

export const runtime = 'nodejs'
export const alt = `${SITE_NAME}｜${SITE_SCOPE_PHRASE}`
export const size = { width: 1200, height: 630 }
export const contentType = 'image/png'

export default function OpenGraphImage() {
  // This static card uses fixed branding, so keep next/og's default cache policy.
  return shareImage(size)
}
