'use client'

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, CheckCircle2, Lock, LockOpen, Pencil, Undo2 } from 'lucide-react'
import { btnPrimary, btnSecondary, cardCls, Field, inputCls, Notice } from '@/components/admin/projects/ui'
import ReportForm from '@/components/annual-report/ReportForm'
import { ReportHistory, ReportSummary } from '@/components/annual-report/ReportSummary'
import { prefillFrom } from '@/lib/annual-report/questions'
import { STATUS_TEXT, formatDateTime } from '@/lib/annual-report/types'
import { adminSaveReport, rejectUnlock, returnReport, verifyReport, type ReportDetail } from '@/app/admin/rocny-vykaz/actions'

type Dialog = 'return' | 'reject' | null

/** Kontrola výkazu úradom: prijať, vrátiť na opravu, odomknúť, opraviť údaje. */
export default function ReportReview({ detail }: { detail: ReportDetail }) {
  const { round, parish, report, previous, log } = detail
  const router = useRouter()
  const [editing, setEditing] = useState(false)
  const [dialog, setDialog] = useState<Dialog>(null)
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  const run = (fn: () => Promise<{ success: boolean; error?: string }>) =>
    start(async () => {
      setError(null)
      try {
        const res = await fn()
        if (!res.success) return setError(res.error ?? 'Akcia zlyhala.')
        setDialog(null)
        setNote('')
        router.refresh()
      } catch {
        setError('Akcia zlyhala.')
      }
    })

  const status = report?.status ?? 'missing'
  const unlocking = status === 'verified'

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <Link href={`/admin/rocny-vykaz?rok=${round.year}`} className="inline-flex items-center gap-2 text-sm font-bold text-gray-500 hover:text-blue-600">
        <ArrowLeft size={16} /> Ročný výkaz {round.year}
      </Link>

      <div className={cardCls}>
        <h1 className="text-2xl font-black text-gray-900">{parish.name}</h1>
        <p className="mt-1 font-bold text-gray-700 inline-flex items-center gap-1.5">
          {status === 'verified' && <Lock size={15} className="text-emerald-600" />} Rok {round.year} · {STATUS_TEXT[status]}
        </p>
        {report?.submitted_at && <p className="text-sm text-gray-500">Odoslané {formatDateTime(report.submitted_at)}{report.submitted_name && ` · ${report.submitted_name}`}</p>}
        {report?.verified_at && <p className="text-sm text-gray-500">Prijaté {formatDateTime(report.verified_at)}{report.verified_name && ` · ${report.verified_name}`}</p>}
        {report?.unlock_requested_at && (
          <div className="mt-4 rounded-2xl bg-amber-50 border border-amber-200 p-4 text-sm text-amber-900">
            <p className="font-black">Farár žiada o odomknutie · {formatDateTime(report.unlock_requested_at)}</p>
            <p className="whitespace-pre-line">{report.unlock_reason}</p>
          </div>
        )}
        {report?.status === 'returned' && report.review_note && <p className="mt-4 rounded-2xl bg-red-50 border border-red-100 p-4 text-sm text-red-900 whitespace-pre-line"><b>Na opravu:</b> {report.review_note}</p>}

        {!editing && (
          <div className="mt-5 flex flex-wrap gap-2">
            {status === 'submitted' && (
              <button type="button" disabled={pending} onClick={() => run(() => verifyReport(report!.id, report!.version))} className={btnPrimary}>
                <CheckCircle2 size={16} /> Overiť a prijať
              </button>
            )}
            {(status === 'submitted' || unlocking) && (
              <button type="button" disabled={pending} onClick={() => setDialog('return')} className={btnSecondary}>
                {unlocking ? <LockOpen size={15} /> : <Undo2 size={15} />} {unlocking ? 'Odomknúť na opravu' : 'Vrátiť na opravu'}
              </button>
            )}
            {report?.unlock_requested_at && (
              <button type="button" disabled={pending} onClick={() => setDialog('reject')} className={btnSecondary}>Zamietnuť žiadosť</button>
            )}
            <button type="button" disabled={pending} onClick={() => setEditing(true)} className={btnSecondary}>
              <Pencil size={15} /> {status === 'submitted' || unlocking ? 'Opraviť údaje' : 'Vyplniť za farnosť'}
            </button>
          </div>
        )}

        {dialog && !editing && (
          <div className="mt-5 space-y-3">
            <Field label={dialog === 'reject' ? 'Dôvod zamietnutia' : 'Čo má farár opraviť'} hint={dialog === 'return' && report?.unlock_requested_at ? 'Nepovinné – farár sám požiadal o odomknutie.' : 'Farár text uvidí v kňazskej zóne.'}>
              <textarea rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} className={inputCls} />
            </Field>
            <div className="flex gap-2">
              <button type="button" disabled={pending} onClick={() => run(() => (dialog === 'reject' ? rejectUnlock : returnReport)(report!.id, report!.version, note))} className={btnPrimary}>
                {dialog === 'reject' ? 'Zamietnuť' : unlocking ? 'Odomknúť' : 'Vrátiť farárovi'}
              </button>
              <button type="button" onClick={() => setDialog(null)} className={btnSecondary}>Zrušiť</button>
            </div>
          </div>
        )}
        {error && <div className="mt-4"><Notice kind="error">{error}</Notice></div>}
      </div>

      {editing ? (
        <ReportForm
          year={round.year}
          initial={report?.answers ?? prefillFrom(previous?.answers ?? null)}
          previous={previous?.answers ?? null}
          submitLabel="Uložiť údaje"
          onSubmit={(a) => adminSaveReport(parish.id, round.year, report?.version ?? null, a)}
          onDone={() => {
            setEditing(false)
            router.refresh()
          }}
          onCancel={() => setEditing(false)}
        />
      ) : report ? (
        <ReportSummary year={round.year} answers={report.answers} previous={previous?.answers ?? null} original={report.original} warnings />
      ) : null}
      <ReportHistory log={log} />
    </div>
  )
}
