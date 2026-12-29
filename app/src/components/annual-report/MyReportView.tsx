'use client'

import { useCallback, useState } from 'react'
import { useRouter } from 'next/navigation'
import { CheckCircle2, Clock, Loader2, Lock, LockOpen, Pencil, Undo2 } from 'lucide-react'
import { prefillFrom, type Answers } from '@/lib/annual-report/questions'
import { formatDateTime, type Report, type ReportLogEntry } from '@/lib/annual-report/types'
import { requestReportUnlock, saveReportDraft, submitReport } from '@/app/(shared)/knazska-zona/vykaz/actions'
import ReportForm from './ReportForm'
import { ReportHistory, ReportSummary } from './ReportSummary'

/** Výkaz farnosti pre farára: vyplnenie, úprava do prijatia, zámok a žiadosť o odomknutie. */
export default function MyReportView({ parishId, year, report, previous, editable, log }: { parishId: string; year: number; report: Report | null; previous: Answers | null; editable: boolean; log: ReportLogEntry[] }) {
  const router = useRouter()
  const [editing, setEditing] = useState(false)
  const draft = !report || report.status === 'draft' || report.status === 'returned'
  const onDraft = useCallback((a: Answers) => saveReportDraft(parishId, year, a), [parishId, year])

  if (editable && (draft || editing)) {
    return (
      <div className="space-y-6">
        {report?.status === 'returned' && (
          <div className="rounded-2xl bg-red-50 border border-red-200 p-5 text-red-900">
            <p className="font-extrabold inline-flex items-center gap-2"><Undo2 size={18} /> Výkaz je vrátený na opravu</p>
            {report.review_note && <p className="mt-1 whitespace-pre-line">{report.review_note}</p>}
          </div>
        )}
        <ReportForm
          key={draft ? 'draft' : 'edit'}
          year={year}
          initial={report?.answers ?? prefillFrom(previous)}
          previous={previous}
          prefilled={!!previous && (!report || report.status === 'draft')}
          submitLabel={report?.submitted_at ? 'Odoslať opravu' : 'Odoslať výkaz'}
          confirmText="Odoslať výkaz biskupskému úradu? Kým ho úrad neprijme, môžete ho ešte opraviť."
          onDraft={draft ? onDraft : undefined}
          onSubmit={(a) => submitReport(parishId, year, a)}
          onDone={() => {
            setEditing(false)
            router.refresh()
            window.scrollTo({ top: 0, behavior: 'smooth' })
          }}
          onCancel={draft ? undefined : () => setEditing(false)}
        />
        <ReportHistory log={log} />
      </div>
    )
  }

  if (!report) return <p className="rounded-2xl bg-white border border-blue/10 p-8 text-center text-mute">Za tento rok nie je evidovaný žiadny výkaz a ročník je už uzavretý.</p>

  const verified = report.status === 'verified'
  return (
    <div className="space-y-6">
      <div className={`rounded-2xl border p-5 flex flex-wrap items-start justify-between gap-4 ${verified ? 'bg-emerald-50 border-emerald-200' : 'bg-blue-soft/50 border-blue/15'}`}>
        <div>
          <p className="font-extrabold text-ink inline-flex items-center gap-2">
            {verified ? <Lock size={18} className="text-emerald-700" /> : <Clock size={18} className="text-blue" />}
            {verified ? 'Výkaz je prijatý a zamknutý' : 'Výkaz je odoslaný a čaká na overenie'}
          </p>
          {report.submitted_at && (
            <p className="text-sm text-ink/80 mt-1">
              Odoslané {formatDateTime(report.submitted_at)}{report.submitted_name && ` · ${report.submitted_name}`}
            </p>
          )}
          {verified && report.verified_at && (
            <p className="text-sm text-ink/80 inline-flex items-center gap-1.5">
              <CheckCircle2 size={14} /> Prijaté {formatDateTime(report.verified_at)}
            </p>
          )}
        </div>
        {editable && (
          <button type="button" onClick={() => setEditing(true)} className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-white border border-blue/20 text-sm font-extrabold text-blue hover:bg-blue-soft/40 cursor-pointer">
            <Pencil size={15} /> Upraviť výkaz
          </button>
        )}
      </div>
      {verified && <UnlockRequest parishId={parishId} year={year} report={report} />}
      <ReportSummary year={year} answers={report.answers} previous={previous} original={report.original} />
      <ReportHistory log={log} />
    </div>
  )
}

function UnlockRequest({ parishId, year, report }: { parishId: string; year: number; report: Report }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (report.unlock_requested_at) {
    return (
      <div className="rounded-2xl bg-amber-50 border border-amber-200 p-5 text-sm text-amber-900">
        <p className="font-extrabold inline-flex items-center gap-2"><LockOpen size={16} /> O odomknutie ste požiadali {formatDateTime(report.unlock_requested_at)}</p>
        <p className="mt-1 whitespace-pre-line">{report.unlock_reason}</p>
      </div>
    )
  }
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="inline-flex items-center gap-2 text-sm font-bold text-blue hover:underline cursor-pointer">
        <LockOpen size={15} /> Našli ste chybu? Požiadajte o odomknutie
      </button>
    )
  }
  const send = async () => {
    setBusy(true)
    setError(null)
    try {
      const res = await requestReportUnlock(parishId, year, reason)
      if (res.success) router.refresh()
      else setError(res.error)
    } catch {
      setError('Žiadosť sa nepodarilo odoslať.')
    }
    setBusy(false)
  }
  return (
    <div className="rounded-2xl bg-white border border-blue/15 p-5 space-y-3">
      <label htmlFor="unlock-reason" className="block font-extrabold text-ink">Čo treba vo výkaze opraviť?</label>
      <textarea id="unlock-reason" rows={3} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} className="w-full rounded-xl border border-blue/20 px-4 py-3 text-sm focus:outline-none focus:ring-4 focus:ring-blue/10" />
      {error && <p role="alert" className="text-sm font-bold text-red-700">{error}</p>}
      <div className="flex gap-2">
        <button type="button" onClick={send} disabled={busy || !reason.trim()} className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue text-white text-sm font-extrabold disabled:opacity-50 cursor-pointer">
          {busy && <Loader2 size={15} className="animate-spin" />} Odoslať žiadosť
        </button>
        <button type="button" onClick={() => setOpen(false)} className="px-4 py-2.5 rounded-xl text-sm font-bold text-mute hover:text-ink cursor-pointer">Zrušiť</button>
      </div>
    </div>
  )
}
