import type { Metadata } from 'next'
import NotFoundScreen from '@/components/NotFoundScreen'
import { cache } from 'react'
import Link from 'next/link'
import {
  ArrowLeft,
  Building2,
  Calendar,
  ChevronRight,
  Globe,
  Sparkles,
  Star,
  Users,
} from 'lucide-react'
import { getIdolMarkSrc, resolveIdolColor } from '@/lib/idolMarks'
import IdolAvatar from '@/components/IdolAvatar'
import EventCard from '@/components/EventCard'
import { PAGE_HERO_SHELL } from '@/app/schedule/scheduleTheme'
import { buildIdolMeta } from '@/lib/seo/metadata'
import { getIdolDetail, getIdolPastEventsForPage } from './data'
import { getIdolMembersForPage } from './members'
import IdolMembersSection from './IdolMembersSection'
import { resolveMemberCount } from '@/lib/idolMembers'
import PastEventsSection from './PastEventsSection'
import FollowIdolButton from './FollowIdolButton'
import SubscribeCalendarButton from './SubscribeCalendarButton'
import IdolSocialLinks from './IdolSocialLinks'
import StaleDayGuard from '@/components/StaleDayGuard'
import { getActiveIdols } from '@/lib/supabase/events'
import { taipeiToday } from '@/lib/taipeiDate'
import clsx from 'clsx'
import IdolCover from './IdolCover'
import RelatedIdolsSection from './RelatedIdolsSection'
import IdolFanStats from './IdolFanStats'
import IdolOfficialEmbeds from './IdolOfficialEmbeds'

// 與 #253 相同：ISR 5 分鐘。追蹤與訂閱按鈕是 client 元件，伺服器不讀 cookies／登入資料。
export const revalidate = 300
// 建置時沒列到的新偶像，第一次訪問再產生，之後同樣快取 5 分鐘。
export const dynamicParams = true

export async function generateStaticParams() {
  const idols = await getActiveIdols()
  return idols.map(idol => ({ slug: idol.id }))
}

const loadIdolDetail = cache((slug: string) => getIdolDetail(slug, { throwOnQueryError: true }))

type IdolPageProps = { params: Promise<{ slug: string }> }

export async function generateMetadata({ params }: IdolPageProps): Promise<Metadata> {
  const { slug } = await params
  const detail = await loadIdolDetail(slug)
  if (!detail) return { title: '找不到頁面', robots: { index: false, follow: false } }
  return buildIdolMeta(detail.idol, detail.upcoming.length)
}

export default async function IdolDetailPage({ params }: IdolPageProps) {
  const { slug } = await params
  const [detail, pastEvents, members] = await Promise.all([
    loadIdolDetail(slug),
    getIdolPastEventsForPage(slug),
    getIdolMembersForPage(slug),
  ])
  // Next.js 15 呼叫 notFound 時，第一口 HTML 會是空的錯誤殼，要等 JS 才畫出 404。
  // 改為直接輸出與全站相同的「找不到頁面」畫面，讓無 JS 也能看到。
  if (!detail) return <NotFoundScreen />
  const { idol, upcoming } = detail
  // 有填在籍成員就用表裡的人數；solo 或沒填沿用 member_count（Super Junior、solo 的 member_count 仍是 NULL）
  const memberCount = resolveMemberCount(idol, members)

  const typeLabel =
    idol.type === 'group' ? '團體 Group' : idol.type === 'solo' ? '個人 Solo' : ''

  return (
    <div className="relative min-h-screen overflow-hidden bg-[radial-gradient(circle_at_12%_0%,rgba(255,90,174,0.16),transparent_24%),linear-gradient(180deg,#17111d_0%,#09070d_100%)] pb-28 text-white">
      <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(90deg,rgba(255,255,255,0.025)_1px,transparent_1px),linear-gradient(180deg,rgba(255,255,255,0.018)_1px,transparent_1px)] bg-[size:34px_34px] opacity-24" />

      <div className="relative mx-auto flex w-full max-w-[520px] flex-col gap-4 px-4 pb-6 pt-8">
        <StaleDayGuard generatedDayKey={taipeiToday()} />
        <Link
          href="/idols"
          className="inline-flex items-center gap-2 self-start rounded-full border border-white/8 bg-white/[0.04] px-3 py-2 text-sm font-medium text-white/72 transition-colors hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          返回名冊
        </Link>

        <section className={clsx(PAGE_HERO_SHELL, 'px-5 py-5')}>
          <IdolCover slug={idol.id} name={idol.name} color={idol.color} />

          <div className="relative">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-medium uppercase tracking-[0.32em] text-white/34">
                  ARTIST DOSSIER
                </p>
              </div>
              <span className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.2em] text-white/44">
                {idol.category ? CATEGORY_LABELS[idol.category] ?? idol.category : 'Idol'}
              </span>
            </div>
            <div className="mt-5 flex items-end gap-4">
              <IdolAvatar
                name={idol.name}
                avatarUrl={idol.avatarUrl}
                markSrc={getIdolMarkSrc(idol.id)}
                color={resolveIdolColor({ slug: idol.id, color: idol.color, name: idol.name })}
                size="lg"
                className="ring-2 ring-white/16"
              />
              <div className="min-w-0 flex-1">
                <h1 className="truncate text-[34px] font-black leading-none text-white">
                  {idol.name}
                </h1>
                {idol.koreanName && (
                  <p className="mt-2 truncate text-sm text-white/56">{idol.koreanName}</p>
                )}
                {idol.agency && (
                  <p className="mt-1 truncate text-xs text-white/46">{idol.agency}</p>
                )}
              </div>
            </div>
            <div className="mt-5">
              <FollowIdolButton idolSlug={idol.id} idolName={idol.name} />
              <IdolFanStats slug={idol.id} />
              <SubscribeCalendarButton slug={slug} />
              <Link href="/me" className="inline-flex min-h-11 items-center text-xs text-white/70 hover:text-white">
                想一次訂閱所有追蹤的偶像？到「追蹤」頁
              </Link>
            </div>
          </div>
        </section>

        <IdolSocialLinks idol={idol} />

        <section className="grid grid-cols-2 gap-2">
          <StatTile label="即將到來" value={`${upcoming.length}`} accent="pink" />
          <StatTile
            label="成員"
            value={memberCount ? `${memberCount}` : '—'}
            accent="slate"
          />
        </section>

        {(idol.type || memberCount || idol.debut || idol.category || idol.agency) && (
          <section className="rounded-[26px] border border-white/8 bg-white/[0.035] p-5">
            <SectionHeader
              icon={<Star className="h-4 w-4 text-[#ff8bc8]" />}
              title="檔案資訊"
            />
            <div className="grid grid-cols-2 gap-3">
              {typeLabel && (
                <MetaCard icon={<Users className="h-4 w-4" />} label="類型" value={typeLabel} />
              )}
              {memberCount && (
                <MetaCard
                  icon={<Users className="h-4 w-4" />}
                  label="成員"
                  value={`${memberCount} 人`}
                />
              )}
              {idol.debut && (
                <MetaCard
                  icon={<Calendar className="h-4 w-4" />}
                  label="出道"
                  value={idol.debut}
                />
              )}
              {idol.agency && (
                <MetaCard
                  icon={<Building2 className="h-4 w-4" />}
                  label="經紀公司"
                  value={idol.agency}
                />
              )}
              {idol.category && (
                <MetaCard
                  icon={<Globe className="h-4 w-4" />}
                  label="分類"
                  value={CATEGORY_LABELS[idol.category] ?? idol.category}
                />
              )}
            </div>
          </section>
        )}

        <IdolMembersSection idol={idol} members={members} />

        {idol.description && (
          <section className="rounded-[26px] border border-white/8 bg-white/[0.035] p-5">
            <SectionHeader
              icon={<Sparkles className="h-4 w-4 text-[#ff8bc8]" />}
              title="關於這位偶像"
            />
            <p className="text-sm leading-7 text-white/72 whitespace-pre-line">
              {idol.description}
            </p>
          </section>
        )}

        <section className="rounded-[26px] border border-white/8 bg-white/[0.035] p-5">
          <SectionHeader
            icon={<Calendar className="h-4 w-4 text-[#ff8bc8]" />}
            title="即將到來"
            count={upcoming.length}
          />
          {upcoming.length === 0 ? (
            <EmptyState
              title="還沒有公開行程"
              body={`${idol.name} 目前沒有公開的未來活動。按上方「追蹤」後，有新活動會出現在首頁「我追蹤的」，登入的話，官方或媒體確認的新活動也會發站內通知；按「訂閱到行事曆」，官方或媒體確認的新活動會自動加進手機行事曆。`}
              href="/schedule"
              label="看全部行事曆"
              secondary={{ href: '/idols', label: '逛逛其他偶像' }}
            />
          ) : (
            <div className="space-y-2">
              {upcoming.map((event) => (
                <EventCard key={event.id} event={event} />
              ))}
            </div>
          )}
        </section>

        <PastEventsSection events={pastEvents} idolName={idol.name} />

        <IdolOfficialEmbeds idol={idol} />

        <RelatedIdolsSection slug={idol.id} />
      </div>
    </div>
  )
}

const CATEGORY_LABELS: Record<string, string> = {
  kpop: 'K-Pop',
  cpop: 'C-Pop',
  jpop: 'J-Pop',
  idol: 'Idol',
  other: 'Other',
}

function StatTile({
  label,
  value,
  accent,
}: {
  label: string
  value: string
  accent: 'pink' | 'slate'
}) {
  return (
    <div
      className={clsx(
        'rounded-[18px] border px-3 py-3',
        accent === 'pink' && 'border-[#ff6cb7]/20 bg-[#ff4ca1]/10',
        accent === 'slate' && 'border-white/8 bg-white/[0.035]',
      )}
    >
      <p className="text-[10px] font-medium uppercase tracking-[0.2em] text-white/40">
        {label}
      </p>
      <p className="mt-2 text-2xl font-black leading-none text-white">{value}</p>
    </div>
  )
}

function SectionHeader({
  icon,
  title,
  count,
}: {
  icon: React.ReactNode
  title: string
  count?: number
}) {
  return (
    <div className="mb-3 flex items-center gap-2">
      {icon}
      <h2 className="text-sm font-bold text-white">
        {title}
      </h2>
      {count !== undefined && (
        <span className="text-xs font-medium text-[#ff8bc8]">
          {count}
        </span>
      )}
    </div>
  )
}

function MetaCard({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode
  label: string
  value: string
}) {
  return (
    <div className="rounded-[20px] border border-white/8 bg-black/10 px-4 py-3">
      <div className="flex items-start gap-2">
        <span className="mt-0.5 flex-shrink-0 text-white/46">{icon}</span>
        <div className="min-w-0">
          <p className="text-[10px] font-medium uppercase tracking-[0.18em] text-white/34">
            {label}
          </p>
          <p className="mt-1 text-sm font-semibold text-white/78">{value}</p>
        </div>
      </div>
    </div>
  )
}

function EmptyState({
  title,
  body,
  href,
  label,
  secondary,
}: {
  title: string
  body: string
  href: string
  label: string
  secondary: { href: string; label: string }
}) {
  return (
    <div className="rounded-[22px] border border-white/8 bg-black/10 px-4 py-6 text-center">
      <p className="text-base font-semibold text-white">{title}</p>
      <p className="mt-2 text-sm leading-6 text-white/52">{body}</p>
      <div className="mt-3 flex flex-wrap justify-center gap-2">
        <Link
          href={href}
          className="inline-flex min-h-[44px] items-center gap-1 rounded-xl bg-white/10 px-4 text-sm font-semibold text-[#ff8bc8] hover:bg-white/15"
        >
          {label}
          <ChevronRight aria-hidden="true" className="h-4 w-4" />
        </Link>
        <Link
          href={secondary.href}
          className="inline-flex min-h-[44px] items-center rounded-xl border border-white/15 px-4 text-sm font-semibold text-white/80 hover:bg-white/10"
        >
          {secondary.label}
        </Link>
      </div>
    </div>
  )
}
