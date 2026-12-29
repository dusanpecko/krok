import Link from 'next/link'
import { ArrowLeft, ChevronRight, Lock } from 'lucide-react'
import { requireZonePage } from '@/lib/clergy-zone/access'
import { listCategories } from '@/lib/clergy-zone/docs'
import { listMyReports, needsAttention } from '@/lib/annual-report/server'
import { STATUS_TEXT, formatDateTime, formatDay, reportHref } from '@/lib/annual-report/types'
import ZoneShell, { NoZoneAccess } from '@/components/clergy-zone/ZoneShell'

export const dynamic = 'force-dynamic'

/** Ročné výkazy farnosti – čo treba vyplniť a archív odovzdaných (081). */
export default async function MyReportsPage() {
  const access = await requireZonePage('/knazska-zona/vykaz')
  if (!access) return <NoZoneAccess />
  const [categories, items] = await Promise.all([listCategories(access.db), listMyReports(access.user, access.db)])
  const todo = items.filter(needsAttention)
  const done = items.filter((i) => !needsAttention(i) && i.report)

  return (
    <ZoneShell access={{ name: access.name, canManage: access.canManage }} categories={categories}>
      <Link href="/knazska-zona" className="inline-flex items-center gap-1.5 text-sm font-extrabold text-blue hover:underline mb-6">
        <ArrowLeft size={14} /> Kňazská zóna
      </Link>
      <h2 className="text-3xl font-light tracking-tight">Ročné výkazy farnosti</h2>
      {items.length === 0 && (
        <p className="mt-6 rounded-2xl bg-white border border-blue/10 p-6 text-mute">Ročný výkaz vypĺňa farár alebo administrátor farnosti. K Vášmu účtu momentálne nie je priradený žiadny výkaz.</p>
      )}
      {[
        { title: 'Treba vyplniť', list: todo },
        { title: 'Vyplnené výkazy', list: done },
      ].map(({ title, list }) =>
        list.length ? (
          <section key={title} className="mt-8">
            <h3 className="text-xs font-black uppercase tracking-widest text-mute mb-3">{title}</h3>
            <ul className="space-y-3">
              {list.map(({ round, parish, report }) => (
                <li key={`${round.year}-${parish.id}`}>
                  <Link href={reportHref(parish.id, round.year)} className="group flex items-center gap-4 rounded-2xl bg-white border border-blue/10 p-5 hover:border-blue/40 transition-colors">
                    <span className="text-2xl font-light text-blue tabular-nums">{round.year}</span>
                    <span className="flex-1 min-w-0">
                      <span className="block font-extrabold text-ink">{parish.name}</span>
                      <span className="flex items-center gap-1.5 text-sm text-mute">
                        {report?.status === 'verified' && <Lock size={13} />}
                        {STATUS_TEXT[report?.status ?? 'missing']}
                        {report?.submitted_at ? ` · odoslané ${formatDateTime(report.submitted_at)}` : ` · do ${formatDay(round.deadline)}`}
                      </span>
                    </span>
                    <ChevronRight size={18} className="text-mute group-hover:text-blue" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null,
      )}
    </ZoneShell>
  )
}
