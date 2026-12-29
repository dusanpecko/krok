import Link from 'next/link'
import { ArrowRight, CheckCircle2, CircleAlert } from 'lucide-react'
import { requireZonePage } from '@/lib/clergy-zone/access'
import { listCategories } from '@/lib/clergy-zone/docs'
import { listMyForms } from '@/lib/clergy-forms/server'
import { formHref, formatDateTime, formatDay, needsAction } from '@/lib/clergy-forms/types'
import ZoneShell, { NoZoneAccess } from '@/components/clergy-zone/ZoneShell'

export const dynamic = 'force-dynamic'

/** Listy na potvrdenie – čakajúce aj staršie. */
export default async function ClergyFormsPage() {
  const access = await requireZonePage('/knazska-zona/tlaciva')
  if (!access) return <NoZoneAccess />
  const [categories, forms] = await Promise.all([listCategories(access.db), listMyForms(access.user)])
  return (
    <ZoneShell access={{ name: access.name, canManage: access.canManage }} categories={categories}>
      <h2 className="text-3xl font-light tracking-tight mb-6">Listy na potvrdenie</h2>
      {!forms.length && <p className="rounded-2xl bg-white border border-blue/10 p-6 text-mute">Nemáte žiadny list na potvrdenie.</p>}
      <ul className="space-y-3">
        {forms.map(({ form, recipient }) => (
          <li key={form.id}>
            <Link href={formHref(form.slug)} className="flex items-center gap-4 rounded-2xl bg-white border border-blue/10 p-5 hover:border-blue/40">
              {needsAction({ form, recipient }) ? <CircleAlert className="shrink-0 text-red-600" /> : <CheckCircle2 className="shrink-0 text-green-700" />}
              <span className="flex-1 min-w-0">
                <span className="block font-extrabold">{form.title}</span>
                <span className="block text-sm text-mute">{recipient.confirmed_at ? `Potvrdené ${formatDateTime(recipient.confirmed_at)}` : form.status === 'closed' ? 'Uzavreté' : `Potvrďte do ${formatDay(form.deadline)}`}</span>
              </span>
              <ArrowRight size={18} className="shrink-0 text-blue" />
            </Link>
          </li>
        ))}
      </ul>
    </ZoneShell>
  )
}
