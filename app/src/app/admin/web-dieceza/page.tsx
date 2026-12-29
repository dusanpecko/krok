import { redirect } from 'next/navigation'
import { getSessionUser, getUserAccess } from '@/lib/auth'
import { hasAnyDiocesePermission } from '@/lib/diocese/permissions'
import DioceseDashboardView from './DioceseDashboardView'

export const dynamic = 'force-dynamic'

/** Web diecézy → Prehľad (dashboard webu dcza.sk). */
export default async function DioceseWebAdmin() {
  const user = await getSessionUser()
  if (!user) redirect('/prihlasenie?redirect=/admin/web-dieceza')
  const access = await getUserAccess(user.id)
  if (!hasAnyDiocesePermission(access.isAdmin, access.permissions)) redirect('/admin')
  return <DioceseDashboardView user={user} access={access} />
}
