import { ForbiddenError } from '@/lib/auth'
import ClergyFormsAdmin from '@/components/admin/clergy-forms/ClergyFormsAdmin'
import { getFormsOverview } from './actions'

export const dynamic = 'force-dynamic'
// e-maily ~160 kňazom môžu trvať dlhšie
export const maxDuration = 300

/** Tlačivá pre kňazov s potvrdením cez Google (083). */
export default async function ClergyFormsAdminPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const { id } = await searchParams
  const data = await getFormsOverview(id).catch((e) => {
    if (e instanceof ForbiddenError) return null
    throw e
  })
  if (!data) return <p className="text-gray-500">Žiadne tlačivo zatiaľ nie je sprístupnené.</p>
  return <ClergyFormsAdmin key={data.form.id} data={data} />
}
