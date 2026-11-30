import { ChevronDown, UsersRound } from 'lucide-react'
import { resolveIdolColor } from '@/lib/idolMarks'
import { formatMemberBirthDate, formatNationality, memberInitial, type IdolMember } from '@/lib/idolMembers'

/**
 * 藝人頁「成員」（藝人主頁豐富化 PR 5）。伺服器元件、不需要 JS（用 <details> 展開）。
 * 頭像只用團體色＋藝名第一個字（自製），不顯示、不存、不熱連任何照片。
 * solo 或還沒填成員：整區不顯示。
 */
export default function IdolMembersSection({
  idol,
  members,
}: {
  idol: { id: string; name: string; color?: string | null; type?: string | null }
  members: IdolMember[]
}) {
  if (idol.type === 'solo' || members.length === 0) return null
  const color = resolveIdolColor({ slug: idol.id, color: idol.color, name: idol.name })

  return (
    <section aria-labelledby="idol-members-heading" className="rounded-[26px] border border-white/8 bg-white/[0.035] p-5">
      <div className="mb-3 flex items-center gap-2">
        <UsersRound aria-hidden="true" className="h-4 w-4 text-[#ff8bc8]" />
        <h2 id="idol-members-heading" className="text-sm font-bold text-white">
          成員
        </h2>
        <span className="text-xs text-white/56">{members.length} 人</span>
      </div>
      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {members.map((member) => {
          const birth = formatMemberBirthDate(member.birthDate)
          const nationality = formatNationality(member.nationality)
          const hasDetail = Boolean(birth || nationality)
          const summary = (
            <>
              <span
                aria-hidden="true"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-base font-black text-white ring-1 ring-white/16"
                style={{ backgroundColor: color }}
              >
                {memberInitial(member.stageName)}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-white">{member.stageName}</span>
                {(member.nativeName || member.position) && (
                  <span className="block truncate text-xs text-white/60">
                    {[member.nativeName, member.position].filter(Boolean).join('・')}
                  </span>
                )}
              </span>
            </>
          )
          return (
            <li key={member.id} className="rounded-2xl border border-white/8 bg-black/10">
              {hasDetail ? (
                <details className="group">
                  <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-3 py-2 [&::-webkit-details-marker]:hidden">
                    {summary}
                    <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 text-white/50 transition-transform group-open:rotate-180" />
                    <span className="sr-only">（展開看生日與國籍）</span>
                  </summary>
                  <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 px-3 pb-3 text-xs text-white/70">
                    {birth && (
                      <>
                        <dt className="text-white/50">生日</dt>
                        <dd>{birth}</dd>
                      </>
                    )}
                    {nationality && (
                      <>
                        <dt className="text-white/50">國籍</dt>
                        <dd>{nationality}</dd>
                      </>
                    )}
                  </dl>
                </details>
              ) : (
                <div className="flex min-h-14 items-center gap-3 px-3 py-2">{summary}</div>
              )}
            </li>
          )
        })}
      </ul>
      <p className="mt-3 text-[11px] leading-snug text-white/50">資料來自官方網站公開資訊；頭像為本站自製的字母圖示。</p>
    </section>
  )
}
