import { pageMetadata } from '@/lib/seo/metadata'

// Must #12：ISR，最多 5 分鐘重新產生一次；不可使用 cookies()／headers()／登入資料。
export const revalidate = 300

import { Calendar } from 'lucide-react'
import { getPublishedEvents } from '@/lib/supabase/events'
import { listUpcomingEvents } from '@/lib/upcomingEvents'
import StaleDayGuard from '@/components/StaleDayGuard'
import { taipeiToday } from '@/lib/taipeiDate'
import ScheduleClient from './ScheduleClient'
import { PAGE_HERO_SHELL } from './scheduleTheme'

export const metadata = pageMetadata('/schedule', '偶像活動行事曆', '查看近期在台灣、日本、韓國、香港、澳門、新加坡、馬來西亞、泰國、菲律賓與線上的偶像演唱會、見面會、售票及直播行程。活動資訊整理自官方與可信媒體等公開來源，場次日期、開始時間、地點及售票方式以主辦公告為準。')

export default async function SchedulePage() {
  const events = listUpcomingEvents(await getPublishedEvents({ throwOnQueryError: true }))

  return (
    <div className="relative flex flex-col gap-0 overflow-hidden bg-[radial-gradient(circle_at_top_left,rgba(255,92,178,0.12),transparent_24%),linear-gradient(180deg,#140f18_0%,#0a0910_100%)] pt-8 pb-6">
      <StaleDayGuard generatedDayKey={taipeiToday()} />
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_18%_9%,rgba(255,95,177,0.1),transparent_18%)]" />

      <div className="px-3">
        <div className={PAGE_HERO_SHELL}>
          <div className="absolute inset-x-0 top-0 h-px bg-[linear-gradient(90deg,transparent,rgba(255,110,193,0.55),transparent)]" />

          <div className="px-4 pt-6 pb-5">
            <div className="mb-4 flex items-center justify-between gap-3">
              <div className="inline-flex items-center gap-2 text-[10px] font-medium uppercase tracking-[0.34em] text-white/35">
                <span className="h-2 w-2 rounded-full border border-[#ff6bbd]/60" />
                <span>IDOL · RHYTHM</span>
              </div>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <Calendar className="h-5 w-5 text-[#ff63bd]" />
                <h1 className="text-[34px] font-bold leading-none text-white">行程時間軸</h1>
              </div>
              <p className="mt-2 text-xs text-white/48">
                共 {events.length} 筆已確認活動
              </p>
            </div>
          </div>

          <ScheduleClient events={events} />
        </div>
      </div>
    </div>
  )
}
