'use client'

import { useMemo, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ChevronRight, ClipboardList, FileSpreadsheet, Lock, LockOpen, Mail, Plus, Rocket, Save } from 'lucide-react'
import { btnPrimary, btnSecondary, cardCls, checkboxCls, Field, inputCls, Notice } from '@/components/admin/projects/ui'
import { STATUS_TEXT, formatDateTime, formatDay } from '@/lib/annual-report/types'
import { formatNumber } from '@/lib/annual-report/questions'
import { createNextRound, exportReportsXlsx, openRound, sendReportReminders, updateRound, type ReportRow, type ReportsOverview } from '@/app/admin/rocny-vykaz/actions'

type Filter = 'check' | 'waiting' | 'verified' | 'all'
type Msg = { kind: 'success' | 'error' | 'info'; text: string } | null

const toCheck = (r: ReportRow) => r.status === 'submitted' || (r.status === 'verified' && r.unlock_requested)
const notDelivered = (r: ReportRow) => r.status === 'missing' || r.status === 'draft' || r.status === 'returned'

const STATUS_CLS: Record<ReportRow['status'], string> = {
  missing: 'bg-gray-100 text-gray-600',
  draft: 'bg-amber-50 text-amber-800',
  submitted: 'bg-blue-50 text-blue-700',
  returned: 'bg-red-50 text-red-700',
  verified: 'bg-emerald-50 text-emerald-700',
}

function download(fileName: string, base64: string) {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  a.click()
  URL.revokeObjectURL(url)
}

export default function AnnualReportsAdmin({ data }: { data: ReportsOverview }) {
  const { round, rows, totals, years } = data
  const router = useRouter()
  const check = rows.filter(toCheck)
  const [filter, setFilter] = useState<Filter>(check.length ? 'check' : 'all')
  const [search, setSearch] = useState('')
  const [deadline, setDeadline] = useState(round.deadline)
  const [notifyEmails, setNotifyEmails] = useState(round.notify_emails.join(', '))
  const [closed, setClosed] = useState(round.status === 'closed')
  const [msg, setMsg] = useState<Msg>(null)
  const [pending, start] = useTransition()

  const real = rows.filter((r) => !r.demo)
  const counts: Record<Filter, number> = { check: check.length, waiting: rows.filter(notDelivered).length, verified: rows.filter((r) => r.status === 'verified').length, all: rows.length }
  const shown = useMemo(() => {
    const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    return rows
      .filter((r) => (filter === 'check' ? toCheck(r) : filter === 'waiting' ? notDelivered(r) : filter === 'verified' ? r.status === 'verified' : true))
      .filter((r) => norm(`${r.name} ${r.deanery ?? ''}`).includes(norm(search)))
  }, [rows, filter, search])

  const run = (fn: () => Promise<{ success: boolean; error?: string }>, ok: string) =>
    start(async () => {
      setMsg(null)
      try {
        const res = await fn()
        setMsg(res.success ? { kind: 'success', text: ok } : { kind: 'error', text: res.error ?? 'Akcia zlyhala.' })
        router.refresh()
      } catch {
        setMsg({ kind: 'error', text: 'Akcia zlyhala.' })
      }
    })

  const onExport = () =>
    start(async () => {
      setMsg(null)
      try {
        const res = await exportReportsXlsx(round.year)
        if (res.success) download(res.fileName, res.base64)
        else setMsg({ kind: 'error', text: res.error })
      } catch {
        setMsg({ kind: 'error', text: 'Export zlyhal.' })
      }
    })

  const waitingReal = real.filter(notDelivered).length
  const onRemind = () => {
    if (!window.confirm(`Poslať pripomienku správcom farností, ktoré výkaz za rok ${round.year} ešte neodovzdali (${waitingReal})?`)) return
    start(async () => {
      setMsg(null)
      try {
        const res = await sendReportReminders(round.year)
        if (!res.success) return setMsg({ kind: 'error', text: res.error })
        setMsg({
          kind: res.failed ? 'error' : 'success',
          text: `Odoslané: ${res.sent}.${res.failed ? ` Neodoslané: ${res.failed}.` : ''}${res.without.length ? ` Bez správcu s e-mailom: ${res.without.join(', ')}.` : ''}`,
        })
      } catch {
        setMsg({ kind: 'error', text: 'Odosielanie zlyhalo. Časť pripomienok mohla odísť – skontrolujte históriu e-mailov.' })
      }
    })
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-gray-900 flex items-center gap-2">
            <ClipboardList className="text-blue-600" /> Ročný výkaz farností
          </h1>
          <p className="text-gray-500 mt-1">Annuario Pontificio a Ročný výkaz pre MK SR · termín {formatDay(round.deadline)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label="Rok" value={round.year} onChange={(e) => router.push(`/admin/rocny-vykaz?rok=${e.target.value}`)} className="px-4 py-2.5 rounded-xl border border-gray-200 bg-white text-sm font-black text-gray-900">
            {years.map((y) => (
              <option key={y} value={y}>Rok {y}</option>
            ))}
          </select>
          <button type="button" onClick={onExport} disabled={pending} className={btnSecondary}>
            <FileSpreadsheet size={15} /> Export do Excelu
          </button>
          {round.status === 'open' && waitingReal > 0 && (
            <button type="button" onClick={onRemind} disabled={pending} className={btnSecondary}>
              <Mail size={15} /> Poslať pripomienku
            </button>
          )}
        </div>
      </div>

      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}

      {round.status === 'preview' && (
        <div className="rounded-2xl bg-amber-50 border border-amber-200 p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="text-sm text-amber-900 max-w-2xl">
            <p className="font-black">Skúšobný režim</p>
            <p>
              Ročník {round.year} zatiaľ vidia len určení administrátori. Pohľad farára si vyskúšate v{' '}
              <Link href="/knazska-zona" className="font-bold underline">kňazskej zóne</Link> na skúšobnej farnosti. Do súčtov a exportu sa skúšobná farnosť nepočíta.
            </p>
          </div>
          {round.year === years[0] && (
            <button
              type="button"
              disabled={pending}
              onClick={() => {
                if (window.confirm(`Sprístupniť výkaz za rok ${round.year} všetkým farnostiam?\n\nFarárom sa v kňazskej zóne zobrazí výzva na vyplnenie. Všetky skúšobné výkazy z náhľadu sa natrvalo zmažú, importované údaje ostanú. Krok sa nedá vrátiť.`))
                  run(() => openRound(round.year), `Výkaz za rok ${round.year} je sprístupnený farnostiam.`)
              }}
              className={btnPrimary}
            >
              <Rocket size={16} /> Sprístupniť farnostiam
            </button>
          )}
        </div>
      )}

      <div className={cardCls}>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter">
            {([['check', 'Na kontrolu'], ['waiting', 'Neodovzdané'], ['verified', 'Prijaté'], ['all', 'Všetky']] as [Filter, string][]).map(([key, label]) => (
              <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)} className={`px-4 py-2 rounded-xl text-sm font-bold cursor-pointer ${filter === key ? 'bg-blue-600 text-white' : 'text-gray-600 hover:bg-gray-50'}`}>
                {label} <span className={key === 'check' && counts.check ? 'ml-1 px-1.5 rounded-full bg-red-600 text-white text-xs' : 'opacity-60'}>{counts[key]}</span>
              </button>
            ))}
          </div>
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Farnosť alebo dekanát…" className="px-4 py-2 rounded-xl border border-gray-200 text-sm w-full sm:w-64" />
        </div>
        <ul className="divide-y divide-gray-100">
          {shown.map((r) => (
            <li key={r.parish_id}>
              <Link href={`/admin/rocny-vykaz/${r.parish_id}/${round.year}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3 px-2 rounded-xl hover:bg-gray-50">
                <span className="flex-1 min-w-[200px]">
                  <span className="block font-bold text-gray-900">{r.name}{r.demo && <span className="ml-2 text-xs text-amber-700">skúšobná</span>}</span>
                  <span className="block text-xs text-gray-500">{r.deanery ?? 'bez dekanátu'}{r.submitted_at && ` · odoslané ${formatDateTime(r.submitted_at)}`}{r.submitted_name && ` · ${r.submitted_name}`}</span>
                </span>
                {r.unlock_requested && <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold bg-red-50 text-red-700"><LockOpen size={12} /> Žiada odomknutie</span>}
                <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold ${STATUS_CLS[r.status]}`}>{r.status === 'verified' && <Lock size={12} />}{STATUS_TEXT[r.status]}</span>
                <ChevronRight size={16} className="text-gray-300" />
              </Link>
            </li>
          ))}
          {!shown.length && <li className="py-8 text-center text-sm text-gray-500">{filter === 'check' ? 'Žiadny výkaz nečaká na kontrolu.' : 'Žiadna farnosť.'}</li>}
        </ul>
      </div>

      <details className={cardCls}>
        <summary className="font-black text-gray-900 cursor-pointer">Súčty za diecézu <span className="font-medium text-gray-500">(odovzdalo {real.filter((r) => r.status === 'submitted' || r.status === 'verified').length} z {real.length} farností)</span></summary>
        <div className="overflow-x-auto mt-4">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-gray-500 text-right">
                <th className="text-left py-2">Údaj</th>
                <th className="px-3">{round.year}</th>
                {data.hasPrevious && <th className="px-3">{round.year - 1}, tie isté farnosti</th>}
                {data.hasPrevious && <th className="px-3">{round.year - 1} spolu</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50 tabular-nums">
              {totals.map((t) => (
                <tr key={t.id} className="text-right">
                  <td className="text-left py-1.5 text-gray-700">{t.label}</td>
                  <td className="px-3 font-black text-gray-900">{formatNumber(t.now)}</td>
                  {data.hasPrevious && <td className="px-3 text-gray-600">{formatNumber(t.prevSame)}</td>}
                  {data.hasPrevious && <td className="px-3 text-gray-600">{formatNumber(t.prevAll)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>

      <details className={cardCls}>
        <summary className="font-black text-gray-900 cursor-pointer">Nastavenie ročníka</summary>
        <div className="mt-4 flex flex-wrap items-end gap-4">
          <Field label="Termín odovzdania">
            <input type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} className={inputCls} />
          </Field>
          <Field label="Upozornenia pre úrad" hint="E-maily oddelené čiarkou: nové a opravené výkazy, žiadosti o odomknutie." className="flex-1 min-w-[280px]">
            <input type="text" value={notifyEmails} onChange={(e) => setNotifyEmails(e.target.value)} className={inputCls} />
          </Field>
          {round.status !== 'preview' && (
            <label className="flex items-center gap-2 text-sm font-bold text-gray-700 py-3">
              <input type="checkbox" checked={closed} onChange={(e) => setClosed(e.target.checked)} className={checkboxCls} /> Ročník je uzavretý (farnosti už nemôžu odosielať)
            </label>
          )}
          <button type="button" disabled={pending} onClick={() => run(() => updateRound(round.year, { deadline, closed, notifyEmails }), 'Nastavenie je uložené.')} className={btnSecondary}>
            <Save size={14} /> Uložiť
          </button>
          {round.year === years[0] && round.status !== 'preview' && (
            <button
              type="button"
              disabled={pending}
              onClick={() => start(async () => {
                const res = await createNextRound()
                if (res.success) router.push(`/admin/rocny-vykaz?rok=${res.year}`)
                else setMsg({ kind: 'error', text: res.error })
              })}
              className={btnSecondary}
            >
              <Plus size={14} /> Pripraviť rok {round.year + 1}
            </button>
          )}
        </div>
      </details>
    </div>
  )
}
