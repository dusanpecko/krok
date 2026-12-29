import { notFound } from 'next/navigation'
import { getClergy } from '../actions'
import { getClergyCelebretData } from '../celebrety/actions'
import { getSessionUser } from '@/lib/auth'
import { listClergyForms } from '@/lib/clergy-forms/server'
import { celebretBaseUrl } from '@/lib/clergy/celebret'
import ClergyDetailView from '@/components/admin/clergy/ClergyDetailView'

export const dynamic = 'force-dynamic'

export default async function ClergyDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound()
  const detail = await getClergy(id)
  if (!detail) notFound()
  // celebret (K6) len pre kňazov a biskupa
  const celebret = ['priest', 'bishop'].includes(detail.person.category ?? '') ? await getClergyCelebretData(id) : null
  // prístup (view_clergy) overilo getClergy
  const user = await getSessionUser()
  const letters = user ? await listClergyForms(id, user.id) : []
  return <ClergyDetailView letters={letters} detail={detail} celebret={celebret} celebretBase={celebretBaseUrl()} />
}
