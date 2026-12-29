import { notFound } from 'next/navigation'
import { ForbiddenError } from '@/lib/auth'
import ReportReview from '@/components/admin/annual-report/ReportReview'
import { getReportDetail } from '../../actions'

export const dynamic = 'force-dynamic'

/** Kontrola výkazu jednej farnosti (081). */
export default async function ReportReviewPage({ params }: { params: Promise<{ parish: string; year: string }> }) {
  const { parish, year } = await params
  if (!/^[0-9a-f-]{36}$/i.test(parish) || !/^\d{4}$/.test(year)) notFound()
  const detail = await getReportDetail(parish, Number(year)).catch((e) => {
    if (e instanceof ForbiddenError) return null
    throw e
  })
  if (!detail) notFound()
  return <ReportReview detail={detail} />
}
