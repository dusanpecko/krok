'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, Check, Loader2, Send } from 'lucide-react'
import { SECTIONS, answerText, answerWarnings, isChoice, isEmpty, missingQuestions, type AnswerValue, type Answers, type Question } from '@/lib/annual-report/questions'

type Result = { success: true } | { success: false; error: string }

/**
 * Formulár ročného výkazu – farár v kňazskej zóne aj úrad v administrácii.
 * onDraft = priebežné ukladanie (len rozpracovaný / vrátený výkaz), onSubmit = odoslanie.
 */
export default function ReportForm({
  year,
  initial,
  previous,
  prefilled = false,
  submitLabel,
  confirmText,
  onDraft,
  onSubmit,
  onDone,
  onCancel,
}: {
  year: number
  initial: Answers
  previous: Answers | null
  /** nový výkaz – stále údaje sú prevzaté z minulého roka */
  prefilled?: boolean
  submitLabel: string
  confirmText?: string
  onDraft?: (a: Answers) => Promise<{ success: true; savedAt: string } | { success: false; error: string }>
  onSubmit: (a: Answers) => Promise<Result>
  onDone: () => void
  onCancel?: () => void
}) {
  const [answers, setAnswers] = useState<Answers>(initial)
  const [showMissing, setShowMissing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [saveState, setSaveState] = useState<'idle' | 'dirty' | 'saving' | 'saved' | 'error'>('idle')

  const latest = useRef(answers)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  // uloženia idú za sebou – odoslanie čaká na posledné z nich
  const queue = useRef<Promise<void>>(Promise.resolve())

  const flush = useCallback(() => {
    if (!onDraft) return
    queue.current = queue.current.then(async () => {
      setSaveState('saving')
      try {
        const res = await onDraft(latest.current)
        setSaveState(res.success ? 'saved' : 'error')
        setError(res.success ? null : res.error)
      } catch {
        setSaveState('error')
        setError('Priebežné uloženie zlyhalo. Skontrolujte pripojenie na internet.')
      }
    })
  }, [onDraft])

  const set = (id: string, value: AnswerValue | undefined) => {
    const next = { ...latest.current, [id]: value }
    latest.current = next
    setAnswers(next)
    setSaveState('dirty')
    if (!onDraft) return
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(flush, 1200)
  }

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])

  // zatvorenie karty s neuloženými zmenami
  useEffect(() => {
    if (saveState !== 'dirty' && saveState !== 'saving' && saveState !== 'error') return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [saveState])

  const missing = useMemo(() => new Set(missingQuestions(answers).map((q) => q.id)), [answers])
  const warnings = useMemo(() => answerWarnings(answers, previous), [answers, previous])
  const total = SECTIONS.reduce((n, s) => n + s.questions.filter((q) => !q.optional).length, 0)

  const submit = async () => {
    setError(null)
    const first = missingQuestions(latest.current)[0]
    if (first) {
      setShowMissing(true)
      document.getElementById(`q-${first.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      return
    }
    const count = Object.keys(warnings).length
    const text = [count ? `Počet upozornení na nezvyčajné hodnoty: ${count}.` : '', confirmText ?? ''].filter(Boolean).join('\n\n')
    if (text && !window.confirm(text)) return
    if (timer.current) clearTimeout(timer.current)
    setBusy(true)
    await queue.current
    try {
      const res = await onSubmit(latest.current)
      if (res.success) {
        setSaveState('idle')
        onDone()
      } else setError(res.error)
    } catch {
      setError('Odoslanie zlyhalo. Skontrolujte pripojenie na internet a skúste to znova.')
    }
    setBusy(false)
  }

  return (
    <div className="space-y-6">
      {prefilled && (
        <p className="rounded-2xl bg-blue-soft/50 border border-blue/10 p-4 text-sm text-ink leading-relaxed">
          Údaje, ktoré sa menia zriedka (rehole, organisti, kostoly, vykurovanie…), sme predvyplnili z roku {year - 1}. Skontrolujte ich, prosím. Ročné počty vyplňte nanovo – vedľa
          každého vidíte minuloročnú hodnotu.
        </p>
      )}

      {SECTIONS.map((s, i) => (
        <fieldset key={s.id} disabled={busy} className="rounded-2xl bg-white border border-blue/10 p-5 sm:p-6">
          <legend className="sr-only">{s.title}</legend>
          <h3 className="text-lg font-extrabold text-ink mb-1">
            <span className="text-blue/50 font-light mr-2">{i + 1}.</span>
            {s.title}
          </h3>
          <div className="divide-y divide-blue/5">
            {s.questions.map((q) => (
              <QuestionRow
                key={q.id}
                q={q}
                value={answers[q.id]}
                previous={previous?.[q.id]}
                prevYear={year - 1}
                invalid={showMissing && missing.has(q.id)}
                warning={warnings[q.id]}
                onChange={(v) => set(q.id, v)}
              />
            ))}
          </div>
        </fieldset>
      ))}

      {error && <p role="alert" className="rounded-2xl bg-red-50 border border-red-200 p-4 text-sm font-bold text-red-800">{error}</p>}

      <div className="sticky bottom-3 z-50 rounded-2xl bg-white border border-blue/15 shadow-lg p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm text-mute">
          <p className="font-bold text-ink">
            Vyplnené {total - missing.size} z {total}
          </p>
          {onDraft && (
            <p className="text-xs" aria-live="polite">
              {saveState === 'saving' || saveState === 'dirty' ? 'Ukladá sa…' : saveState === 'saved' ? 'Rozpracovaný výkaz je uložený.' : saveState === 'error' ? 'Neuložené' : 'Ukladá sa priebežne, môžete sa k nemu vrátiť.'}
            </p>
          )}
        </div>
        <div className="flex gap-2">
          {onCancel && (
            <button type="button" onClick={onCancel} disabled={busy} className="px-4 py-3 rounded-xl border border-blue/15 text-sm font-bold text-ink hover:bg-blue-soft/30 cursor-pointer">
              Zrušiť
            </button>
          )}
          <button type="button" onClick={submit} disabled={busy} className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-blue text-white text-sm font-extrabold hover:bg-blue/90 disabled:opacity-50 cursor-pointer">
            {busy ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />} {submitLabel}
          </button>
        </div>
      </div>
    </div>
  )
}

function QuestionRow({ q, value, previous, prevYear, invalid, warning, onChange }: {
  q: Question
  value: AnswerValue | undefined
  previous: AnswerValue | undefined
  prevYear: number
  invalid: boolean
  warning?: string
  onChange: (v: AnswerValue | undefined) => void
}) {
  const wide = q.type === 'choice' || q.type === 'text'
  return (
    <div id={`q-${q.id}`} className={`py-4 ${invalid ? '-mx-3 px-3 rounded-xl bg-red-50' : ''}`}>
      <div className={wide ? 'space-y-3' : 'flex flex-wrap items-center justify-between gap-x-6 gap-y-2'}>
        <div className={wide ? '' : 'flex-1 min-w-[220px]'}>
          <p id={`l-${q.id}`} className="font-bold text-ink">
            {q.label} {!q.optional && <span className="text-red-600" aria-hidden>*</span>}
          </p>
          {q.hint && <p className="text-xs text-mute">{q.hint}</p>}
          {!isEmpty(previous) && q.type !== 'text' && (
            <p className="text-sm text-mute mt-0.5">
              Rok {prevYear}: <b className="text-ink">{answerText(q, previous)}</b>
            </p>
          )}
        </div>
        <Input q={q} value={value} onChange={onChange} />
      </div>
      {invalid && <p className="text-sm font-bold text-red-700 mt-2">Doplňte odpoveď{q.type === 'number' ? ' – ak nie je čo uviesť, napíšte 0' : ''}.</p>}
      {warning && (
        <p className="text-sm text-amber-800 mt-2 inline-flex items-start gap-1.5">
          <AlertTriangle size={15} className="mt-0.5 shrink-0" /> {warning}
        </p>
      )}
    </div>
  )
}

const boxCls = 'rounded-xl bg-white border border-blue/20 text-ink focus:outline-none focus:ring-4 focus:ring-blue/10 focus:border-blue/50'

function Input({ q, value, onChange }: { q: Question; value: AnswerValue | undefined; onChange: (v: AnswerValue | undefined) => void }) {
  if (q.type === 'number') {
    return (
      <input
        type="text"
        inputMode="numeric"
        aria-labelledby={`l-${q.id}`}
        value={typeof value === 'number' ? String(value) : ''}
        onChange={(e) => {
          const raw = e.target.value.trim()
          // číslice, prípadne vložené s oddeľovačom tisícov (18.500 / 18 500); iné znaky sa neprijmú
          const digits = /^\d{1,3}([.\s]\d{3})+$/.test(raw) ? raw.replace(/\D/g, '') : raw
          if (digits === '') onChange(undefined)
          else if (/^\d{1,8}$/.test(digits) && Number(digits) <= 10_000_000) onChange(Number(digits))
        }}
        className={`${boxCls} w-36 px-4 py-2.5 text-right text-lg font-bold tabular-nums`}
      />
    )
  }
  if (q.type === 'yesno') {
    return (
      <div role="radiogroup" aria-labelledby={`l-${q.id}`} className="flex gap-2">
        {(['yes', 'no'] as const).map((v) => (
          <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(v)} className={`px-6 py-2.5 rounded-xl border text-sm font-bold cursor-pointer ${value === v ? 'bg-blue border-blue text-white' : 'bg-white border-blue/20 text-ink hover:bg-blue-soft/40'}`}>
            {v === 'yes' ? 'Áno' : 'Nie'}
          </button>
        ))}
      </div>
    )
  }
  if (q.type === 'text') {
    return <textarea aria-labelledby={`l-${q.id}`} rows={3} maxLength={2000} value={typeof value === 'string' ? value : ''} onChange={(e) => onChange(e.target.value)} className={`${boxCls} w-full px-4 py-3 text-sm`} />
  }
  const v = isChoice(value) ? value : { options: [] as string[] }
  const toggle = (id: string) => {
    const on = v.options.includes(id)
    if (q.multiple) onChange({ ...v, options: on ? v.options.filter((o) => o !== id) : [...v.options, id] })
    else onChange({ options: [id] })
  }
  return (
    <div role="group" aria-labelledby={`l-${q.id}`} className="grid sm:grid-cols-2 gap-2">
      {q.options!.map((o) => {
        const on = v.options.includes(o.id)
        return (
          <button key={o.id} type="button" role={q.multiple ? 'checkbox' : 'radio'} aria-checked={on} onClick={() => toggle(o.id)} className={`flex items-center gap-2.5 px-4 py-2.5 rounded-xl border text-sm text-left font-bold cursor-pointer ${on ? 'bg-blue-soft border-blue text-blue' : 'bg-white border-blue/20 text-ink hover:bg-blue-soft/40'}`}>
            <span className={`w-5 h-5 shrink-0 border flex items-center justify-center ${q.multiple ? 'rounded' : 'rounded-full'} ${on ? 'bg-blue border-blue text-white' : 'border-blue/30'}`}>{on && <Check size={13} />}</span>
            {o.label}
          </button>
        )
      })}
      <input
        type="text"
        aria-label="Iné"
        placeholder="Iné…"
        maxLength={300}
        value={v.other ?? ''}
        onChange={(e) => onChange({ options: q.multiple || !e.target.value ? v.options : [], other: e.target.value || undefined })}
        className={`${boxCls} px-4 py-2.5 text-sm`}
      />
    </div>
  )
}
