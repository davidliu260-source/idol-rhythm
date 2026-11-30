import Link from 'next/link'
import { getIdolPageHref } from '@/lib/idolHref'
import clsx from 'clsx'

export type EventIdolRef = { id?: string | null; name: string }

/**
 * Idol name(s) on the event detail hero. Each name with a public slug
 * links to /idols/[slug]; names without a slug stay plain text.
 */
export default function EventIdolNameLink({
  idols,
  className,
}: {
  idols: readonly EventIdolRef[]
  className?: string
}) {
  const items = idols.filter(idol => idol.name.trim())
  if (items.length === 0) return null

  return (
    <>
      {items.map((idol, index) => (
        <IdolNamePart key={`${idol.id ?? idol.name}-${index}`} idol={idol} first={index === 0} className={className} />
      ))}
    </>
  )
}

function IdolNamePart({
  idol,
  first,
  className,
}: {
  idol: EventIdolRef
  first: boolean
  className?: string
}) {
  const href = getIdolPageHref(idol.id)
  const hitClass = 'inline-flex min-h-11 min-w-11 max-w-full items-center text-inherit no-underline'
  const name = <span className={clsx('min-w-0 truncate', className)}>{idol.name}</span>

  return (
    <>
      {first ? null : <span aria-hidden="true">、</span>}
      {href ? (
        <Link
          href={href}
          className={clsx(hitClass, 'hover:underline hover:underline-offset-[6px] focus-visible:underline focus-visible:underline-offset-[6px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-black/40')}
        >
          {name}
          <span className="sr-only">（藝人主頁）</span>
        </Link>
      ) : (
        <span className={hitClass}>{name}</span>
      )}
    </>
  )
}
