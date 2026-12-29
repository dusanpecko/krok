import { ForbiddenError } from '@/lib/auth'
import AnnualReportsAdmin from '@/components/admin/annual-report/AnnualReportsAdmin'
import { getReportsOverview } from './actions'

export const dynamic = 'force-dynamic'
// pripomienky ~100 farnostiam môžu trvať dlhšie
export const maxDuration = 300

/** Ročný výkaz farností – prehľad, kontrola a export (081). */
export default async function AnnualReportsPage({ searchParams }: { searchParams: Promise<{ rok?: string }> }) {
  const { rok } = await searchParams
  const overview = await getReportsOverview(rok ? Number(rok) : undefined).catch((e) => {
    if (e instanceof ForbiddenError) return null
    throw e
  })
  if (!overview) return <p className="text-gray-500">Ročný výkaz zatiaľ nie je sprístupnený.</p>
  return <AnnualReportsAdmin key={overview.round.year} data={overview} />
}
