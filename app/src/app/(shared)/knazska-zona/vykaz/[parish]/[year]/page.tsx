import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { requireZonePage } from '@/lib/clergy-zone/access'
import { listCategories } from '@/lib/clergy-zone/docs'
import { canEdit, getMyReport, getPreviousReport, getReportLog } from '@/lib/annual-report/server'
import { REPORT_TITLE } from '@/lib/annual-report/questions'
import { formatDay, reportHref } from '@/lib/annual-report/types'
import ZoneShell, { NoZoneAccess } from '@/components/clergy-zone/ZoneShell'
import MyReportView from '@/components/annual-report/MyReportView'

export const dynamic = 'force-dynamic'

/** Ročný výkaz jednej farnosti – vyplnenie alebo náhľad (081). */
export default async function MyReportPage({ params }: { params: Promise<{ parish: string; year: string }> }) {
  const { parish: parishId, year: yearParam } = await params
  const year = Number(yearParam)
  if (!Number.isInteger(year)) notFound()
  const access = await requireZonePage(reportHref(parishId, year))
  if (!access) return <NoZoneAccess />
  const item = await getMyReport(access.user, parishId, year, access.db)
  if (!item) notFound()
  const { round, parish, report } = item
  const [categories, previous, log] = await Promise.all([
    listCategories(access.db),
    getPreviousReport(access.db, parish.id, year),
    report ? getReportLog(access.db, report.id) : Promise.resolve([]),
  ])

  return (
    <ZoneShell access={{ name: access.name, canManage: access.canManage }} categories={categories} hideReportNotice>
      <Link href="/knazska-zona/vykaz" className="inline-flex items-center gap-1.5 text-sm font-extrabold text-blue hover:underline mb-6">
        <ArrowLeft size={14} /> Ročné výkazy
      </Link>
      <h2 className="text-3xl font-light tracking-tight">{parish.name}</h2>
      <p className="mt-2 mb-6 text-mute leading-relaxed">
        {REPORT_TITLE} <b className="text-ink">za rok {year}</b>
        {round.status !== 'closed' && <> · termín {formatDay(round.deadline)}</>}
      </p>
      {round.status === 'preview' && (
        <p className="mb-6 rounded-2xl bg-amber-50 border border-amber-200 p-4 text-sm font-bold text-amber-900">Skúšobný režim – farnosti dotazník zatiaľ nevidia. Skúšobné výkazy sa pri sprístupnení zmažú.</p>
      )}
      <MyReportView parishId={parish.id} year={year} report={report} previous={previous?.answers ?? null} editable={canEdit(round, report)} log={log} />
    </ZoneShell>
  )
}
