// 這兩個路徑目前直接輸出 NotFoundScreen，不會走到這裡。
// 保留同一份畫面，避免日後若再呼叫 notFound() 又變回空白殼。
import NotFoundScreen from '@/components/NotFoundScreen'

export default function NotFound() {
  return <NotFoundScreen />
}
