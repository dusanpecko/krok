import Link from 'next/link'
import { Building2, HandHeart } from 'lucide-react'
import { getSessionUser, getUserAccess } from '@/lib/auth'
import { getSite } from '@/lib/site-server'
import { hasAnyDiocesePermission, isDioceseOnly } from '@/lib/diocese/permissions'
import KrokDashboard from './KrokDashboard'
import DioceseDashboardView from './web-dieceza/DioceseDashboardView'

export const dynamic = 'force-dynamic'

/**
 * Dashboard administrácie. Diecézne roly (Redaktor…) vidia len prehľad webu diecézy.
 * Kto má prístup ku Kroku aj k diecéze (admin), prepína záložkami; predvolene podľa domény
 * (dcza.sk → diecéza, inak KROK), voľba cez ?prehlad=dieceza|krok.
 */
export default async function AdminDashboardPage({ searchParams }: { searchParams: Promise<{ prehlad?: string }> }) {
  const user = await getSessionUser()
  if (!user) return <KrokDashboard />

  const access = await getUserAccess(user.id)
  if (isDioceseOnly(access.isAdmin, access.permissions)) return <DioceseDashboardView user={user} access={access} />
  if (!hasAnyDiocesePermission(access.isAdmin, access.permissions)) return <KrokDashboard />

  const { prehlad } = await searchParams
  const diocese = prehlad === 'dieceza' || (prehlad !== 'krok' && (await getSite()) === 'dcza')
  const tab = (active: boolean) =>
    `inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold transition-colors ${active ? 'bg-blue-600 text-white shadow' : 'text-gray-500 hover:bg-gray-50'}`

  return (
    <div className="space-y-6">
      <div className="flex gap-1 bg-white p-1.5 rounded-2xl border border-gray-100 shadow-sm w-fit">
        <Link href="/admin?prehlad=krok" className={tab(!diocese)}>
          <HandHeart size={15} /> Fond KROK
        </Link>
        <Link href="/admin?prehlad=dieceza" className={tab(diocese)}>
          <Building2 size={15} /> Web diecézy
        </Link>
      </div>
      {diocese ? <DioceseDashboardView user={user} access={access} /> : <KrokDashboard />}
    </div>
  )
}
