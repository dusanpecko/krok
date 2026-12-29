import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { getSessionUser } from '@/lib/auth'
import { getPrintableForm } from '@/lib/clergy-forms/server'
import { buildDocument, formatDateTime, formatDay, fulfilStatement, printHref } from '@/lib/clergy-forms/types'
import PrintButton from '@/components/celebret/PrintButton'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'List na tlač', robots: { index: false } }

/**
 * Tlač listu pre kňaza (083) na A4: potvrdený list s dokladom o potvrdení, nepotvrdený
 * s miestom na podpis (papierová návratka). Mimo spoločných layoutov – čistá tlač.
 */
export default async function LetterPrintPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const { id } = await searchParams
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) notFound()
  const user = await getSessionUser()
  if (!user) redirect(`/prihlasenie?redirect=${encodeURIComponent(printHref(id))}`)
  const item = await getPrintableForm(user, id)
  if (!item) notFound()
  const { form, recipient: r, hash } = item
  const doc = r.document ?? buildDocument(form, r)

  return (
    <div className="bg-gray-100 min-h-screen print:bg-white">
      <style>{`
        @media print { @page { size: A4; margin: 0 } .no-print { display: none !important } body { background: #fff } }
        .lt { width: 210mm; min-height: 296mm; box-sizing: border-box; margin: 0 auto; padding: 16mm 20mm; background: #fff; color: #111; font: 11.5pt/1.5 Georgia, 'Times New Roman', serif; display: flex; flex-direction: column }
        .lt-box { border: 0.4mm solid #333; border-radius: 2mm; padding: 5mm 6mm; margin-top: 8mm; break-inside: avoid }
        @media screen { .lt { box-shadow: 0 2px 16px rgba(0,0,0,.12); margin-bottom: 10mm } }
        @media screen and (max-width: 220mm) { .lt { width: 100%; padding: 6vw } }
      `}</style>
      <div className="no-print max-w-[210mm] mx-auto p-4 flex items-center justify-between gap-3">
        <p className="text-sm text-gray-600">Na tlač alebo uloženie do PDF.</p>
        <PrintButton />
      </div>
      <article className="lt">
        <header style={{ display: 'flex', alignItems: 'center', gap: '5mm', borderBottom: '0.4mm solid #333', paddingBottom: '4mm' }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- tlač: obrázok musí byť načítaný hneď */}
          <img src="/dcza/erb-240.png" alt="" style={{ height: '20mm' }} />
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: '9pt', letterSpacing: '.08em' }}>RÍMSKOKATOLÍCKA CIRKEV</div>
            <div style={{ fontSize: '15pt', fontWeight: 700 }}>ŽILINSKÁ DIECÉZA</div>
          </div>
          <div style={{ fontSize: '9pt', textAlign: 'right' }}>
            Jána Kalinčiaka 1, 010 01 Žilina
            <br />
            kuria@dcza.sk · www.dcza.sk
          </div>
        </header>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '6mm', fontSize: '10.5pt' }}>
          <span>Prot. č. {doc.ref_no}</span>
          <span>Žilina {formatDay(doc.letter_date)}</span>
        </div>
        {r.test_user && <p style={{ marginTop: '4mm', fontWeight: 700, textAlign: 'center' }}>SKÚŠOBNÝ LIST – NEPLATNÉ</p>}
        <p style={{ marginTop: '8mm', fontWeight: 700 }}>{doc.addressee}</p>
        <h1 style={{ marginTop: '5mm', fontSize: '14pt', fontWeight: 700 }}>{doc.title}</h1>
        <div style={{ marginTop: '5mm', whiteSpace: 'pre-line' }}>{doc.letter}</div>
        <p style={{ marginTop: '6mm', textAlign: 'right', fontWeight: 700 }}>{doc.signed_by}</p>

        <section className="lt-box">
          <p style={{ fontWeight: 700 }}>{r.confirmed_at ? 'POTVRDENIE' : 'NÁVRATKA'}</p>
          <p style={{ marginTop: '2mm' }}>{doc.pledge}</p>
          {r.confirmed_via === 'google' && r.confirmed_at && (
            <p style={{ marginTop: '4mm', fontSize: '10.5pt' }}>
              Elektronicky potvrdené <b>{formatDateTime(r.confirmed_at)}</b> prihlásením cez Google, účet <b>{r.confirmed_email}</b>.
              {hash && <span style={{ display: 'block', marginTop: '1mm', fontSize: '7.5pt', color: '#444', overflowWrap: 'anywhere' }}>Odtlačok znenia (SHA-256): {hash}</span>}
            </p>
          )}
          {r.confirmed_via === 'paper' && r.confirmed_at && <p style={{ marginTop: '4mm', fontSize: '10.5pt' }}>Podpísanú papierovú návratku zaevidoval biskupský úrad {formatDateTime(r.confirmed_at)}.</p>}
          {!r.confirmed_at && (
            <p style={{ marginTop: '12mm', display: 'flex', justifyContent: 'space-between', gap: '10mm' }}>
              <span>Dňa ..............................</span>
              <span>podpis ........................................</span>
            </p>
          )}
        </section>
        {r.fulfilled_at && (
          <section className="lt-box" style={{ marginTop: '5mm' }}>
            <p>{fulfilStatement(form, r)}</p>
            <p style={{ marginTop: '2mm', fontSize: '10.5pt' }}>
              {r.fulfilled_via === 'google' ? `Elektronicky potvrdené ${formatDateTime(r.fulfilled_at)}, účet ${r.fulfilled_email}.` : `Zaevidoval biskupský úrad ${formatDateTime(r.fulfilled_at)}.`}
            </p>
          </section>
        )}
      </article>
    </div>
  )
}
