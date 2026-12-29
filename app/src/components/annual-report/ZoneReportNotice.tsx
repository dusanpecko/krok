import { cache } from 'react'
import Link from 'next/link'
import { ArrowRight, ClipboardList, TriangleAlert } from 'lucide-react'
import { getSessionUser } from '@/lib/auth'
import { REPORT_TITLE } from '@/lib/annual-report/questions'
import { formatDay, reportHref, todaySk } from '@/lib/annual-report/types'
import { listMyReports, needsAttention } from '@/lib/annual-report/server'

// odkaz aj upozornenie na jednej stránke = jedno načítanie
const mine = cache(async () => {
  const user = await getSessionUser()
  return user ? listMyReports(user) : []
})

/** Výrazné upozornenie v kňazskej zóne, kým farár neodošle ročný výkaz (081). */
export async function ZoneReportNotice() {
  const todo = (await mine()).filter(needsAttention)
  if (!todo.length) return null
  const { round, parish, report } = todo[0]
  const returned = report?.status === 'returned'
  const late = !returned && todaySk() > round.deadline
  return (
    <Link
      href={todo.length === 1 ? reportHref(parish.id, round.year) : '/knazska-zona/vykaz'}
      className="group mb-8 flex items-center gap-4 rounded-2xl bg-red-600 text-white p-5 shadow-lg hover:bg-red-700 transition-colors"
    >
      <span className="relative flex shrink-0">
        <span className="absolute inset-0 rounded-full bg-white/50 motion-safe:animate-ping" aria-hidden />
        <span className="relative rounded-full bg-white p-2.5 text-red-600">
          <TriangleAlert size={26} />
        </span>
      </span>
      <span className="flex-1 min-w-0">
        <span className="block font-extrabold text-lg leading-snug">{returned ? 'Opravte vrátený dotazník' : 'Vyplňte dotazník'}</span>
        <span className="block text-sm text-white/90">
          {REPORT_TITLE} za rok {round.year}
        </span>
        <span className="block text-sm font-bold mt-0.5">
          {todo.length === 1 ? parish.name : `Čakajúce výkazy: ${todo.length}`}
          {!returned && ` · ${late ? 'termín uplynul' : 'do'} ${formatDay(round.deadline)}`}
        </span>
      </span>
      <ArrowRight size={22} className="shrink-0 group-hover:translate-x-1 transition-transform" />
    </Link>
  )
}

/** Odkaz v hlavičke zóny – len pre toho, kto výkaz vypĺňa. */
export async function ZoneReportLink() {
  if (!(await mine()).length) return null
  return (
    <Link href="/knazska-zona/vykaz" className="inline-flex items-center gap-1.5 font-bold text-blue hover:underline">
      <ClipboardList size={14} /> Ročné výkazy
    </Link>
  )
}
