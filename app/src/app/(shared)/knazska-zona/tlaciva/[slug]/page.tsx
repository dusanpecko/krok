import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, Printer } from 'lucide-react'
import { requireZonePage } from '@/lib/clergy-zone/access'
import { listCategories } from '@/lib/clergy-zone/docs'
import { getMyForm } from '@/lib/clergy-forms/server'
import { CONFIRM_MESSAGES, buildDocument, canFulfil, canPledge, formHref, formatDateTime, formatDay, fulfilStatement, printHref } from '@/lib/clergy-forms/types'
import ZoneShell, { NoZoneAccess } from '@/components/clergy-zone/ZoneShell'
import ConfirmButton from '@/components/clergy-forms/ConfirmButton'
import ServedDates from '@/components/clergy-forms/ServedDates'

export const dynamic = 'force-dynamic'

/** List na potvrdenie: znenie, potvrdenie cez Google a súkromný zoznam dátumov (083). */
export default async function ClergyFormPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ potvrdenie?: string; potvrdit?: string }> }) {
  const [{ slug }, { potvrdenie, potvrdit }] = await Promise.all([params, searchParams])
  const access = await requireZonePage(formHref(slug))
  if (!access) return <NoZoneAccess />
  const [categories, mine] = await Promise.all([listCategories(access.db), getMyForm(access.user, slug)])
  if (!mine) notFound()
  const { form, recipient } = mine
  const doc = recipient.document ?? buildDocument(form, recipient)
  const count = form.variants[recipient.variant].count
  const { data: dates } = await access.db.from('clergy_form_dates').select('position, served_on').eq('recipient_id', recipient.id)
  const served = Array.from({ length: count }, (_, i) => dates?.find((d) => d.position === i + 1)?.served_on ?? '')
  // ?potvrdit= ostane v adrese, len keď zámer medzitým vypršal
  const outcome = potvrdenie ?? (potvrdit ? 'vyprsane' : 'ok')
  const problem = CONFIRM_MESSAGES[outcome] ?? null

  return (
    <ZoneShell access={{ name: access.name, canManage: access.canManage }} categories={categories} hideFormNotice>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 text-sm font-extrabold text-blue">
        <Link href="/knazska-zona/tlaciva" className="inline-flex items-center gap-1.5 hover:underline">
          <ArrowLeft size={14} /> Listy na potvrdenie
        </Link>
        <a href={printHref(recipient.id)} target="_blank" rel="noopener" className="inline-flex items-center gap-1.5 hover:underline">
          <Printer size={14} /> Vytlačiť list
        </a>
      </div>
      {form.status === 'preview' && (
        <p className="mb-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 p-4 text-sm">
          <b>Skúšobný režim.</b> List vidia len určení administrátori. Skúšobné potvrdenie sa po sprístupnení kňazom zmaže.
        </p>
      )}
      {problem && <p role="alert" className="mb-4 rounded-2xl bg-red-50 border border-red-200 text-red-800 p-4 text-sm font-bold">{problem}</p>}

      <article className="rounded-2xl bg-white border border-blue/10 p-6 sm:p-10">
        <div className="flex flex-wrap justify-between gap-2 text-sm text-mute">
          <span>Prot. č. {doc.ref_no}</span>
          <span>Žilina {formatDay(doc.letter_date)}</span>
        </div>
        <h2 className="mt-6 text-2xl font-light tracking-tight">{doc.title}</h2>
        <p className="mt-4 font-bold">{doc.addressee}</p>
        <div className="mt-6 whitespace-pre-line leading-relaxed">{doc.letter}</div>
        <p className="mt-6 font-bold sm:text-right">{doc.signed_by}</p>
      </article>

      <section className="mt-6 rounded-2xl bg-white border-2 border-blue/30 p-6 sm:p-8">
        <h3 className="text-xs font-black uppercase tracking-widest text-mute mb-3">Potvrdenie</h3>
        <p className="text-lg leading-relaxed">{doc.pledge}</p>
        {recipient.confirmed_at ? (
          <Done text={recipient.confirmed_via === 'google' ? `Potvrdené ${formatDateTime(recipient.confirmed_at)} účtom Google ${recipient.confirmed_email}` : `Papierovú návratku zapísal biskupský úrad ${formatDateTime(recipient.confirmed_at)}`} />
        ) : canPledge(form, recipient) ? (
          <ConfirmButton slug={form.slug} purpose="pledge" hint={`Termín: ${formatDay(form.deadline)}. Google Vás požiada o výber účtu – vyberte svoj diecézny účet. Kópiu potvrdenia dostanete e-mailom.`} />
        ) : (
          <p className="mt-4 text-sm text-mute">Potvrdzovanie je uzavreté. Obráťte sa, prosím, na biskupský úrad.</p>
        )}
      </section>

      {(recipient.fulfilled_at || canFulfil(form, recipient)) && (
        <section className="mt-6 rounded-2xl bg-white border-2 border-blue/30 p-6 sm:p-8">
          <h3 className="text-xs font-black uppercase tracking-widest text-mute mb-3">Odslúženie</h3>
          <p className="text-lg leading-relaxed">{fulfilStatement(form, recipient)}</p>
          {recipient.fulfilled_at ? <Done text={`Potvrdené ${formatDateTime(recipient.fulfilled_at)}`} /> : <ConfirmButton slug={form.slug} purpose="fulfil" hint="Potvrďte, až keď odslúžite všetky sväté omše." />}
        </section>
      )}

      <ServedDates slug={form.slug} year={form.year} initial={served} />
    </ZoneShell>
  )
}

function Done({ text }: { text: string }) {
  return <p className="mt-4 rounded-xl bg-green-50 border border-green-200 text-green-900 px-4 py-3 text-sm font-bold break-words">✓ {text}</p>
}
