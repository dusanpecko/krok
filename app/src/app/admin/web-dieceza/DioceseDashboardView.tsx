import type { User } from '@supabase/supabase-js'
import type { UserAccess } from '@/lib/auth'
import { siteBaseUrl } from '@/lib/site-server'
import { DIOCESE_NAV, DIOCESE_PERM } from '@/lib/diocese/permissions'
import DioceseDashboard from '@/components/admin/diocese/DioceseDashboard'
import { adminDioceseDashboard } from './actions'

/** Dashboard webu diecézy – sekcie podľa oprávnení, prehľad článkov len s oprávnením na články. */
export default async function DioceseDashboardView({ user, access }: { user: User; access: UserAccess }) {
  const can = (p: string) => access.isAdmin || access.permissions.includes(p)
  const posts = can(DIOCESE_PERM.posts) ? await adminDioceseDashboard() : null
  return (
    <DioceseDashboard
      posts={posts}
      sections={DIOCESE_NAV.filter((n) => can(n.permission))}
      name={(user.user_metadata?.full_name as string | undefined) ?? null}
      webUrl={siteBaseUrl('dcza')}
    />
  )
}
