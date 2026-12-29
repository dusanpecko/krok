import { SECTIONS, QUESTION_BY_ID, answerText, answerWarnings, isEmpty, type Answers } from '@/lib/annual-report/questions'
import { LOG_TEXT, formatDateTime, type ReportLogEntry } from '@/lib/annual-report/types'

/** Výkaz na čítanie s porovnaním oproti minulému roku. */
export function ReportSummary({ year, answers, previous, original, warnings = false }: { year: number; answers: Answers; previous: Answers | null; original?: Record<string, string> | null; warnings?: boolean }) {
  const flagged = warnings ? answerWarnings(answers, previous) : {}
  return (
    <div className="rounded-2xl bg-white border border-blue/10 overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs font-black uppercase tracking-widest text-mute">
            <th className="px-5 py-3">Údaj</th>
            <th className="px-5 py-3 text-right">{year}</th>
            {previous && <th className="px-5 py-3 text-right">{year - 1}</th>}
          </tr>
        </thead>
        {SECTIONS.map((s) => {
          const questions = s.questions.filter((q) => !q.optional || !isEmpty(answers[q.id]))
          return (
            <tbody key={s.id} className="border-t border-blue/10">
              <tr>
                <th colSpan={previous ? 3 : 2} scope="rowgroup" className="px-5 pt-4 pb-1 text-left font-extrabold text-blue">{s.title}</th>
              </tr>
              {questions.map((q) => (
                <tr key={q.id} className="align-top">
                  <td className="px-5 py-1.5 text-ink">
                    {q.label}
                    {original?.[q.id] && <span className="block text-xs text-mute">pôvodne napísané: „{original[q.id]}“</span>}
                    {flagged[q.id] && <span className="block text-xs text-amber-800">⚠ {flagged[q.id]}</span>}
                  </td>
                  <td className="px-5 py-1.5 text-right font-bold text-ink tabular-nums whitespace-pre-line">{answerText(q, answers[q.id])}</td>
                  {previous && <td className="px-5 py-1.5 text-right text-mute tabular-nums">{q.type === 'text' ? '' : answerText(q, previous[q.id])}</td>}
                </tr>
              ))}
            </tbody>
          )
        })}
      </table>
    </div>
  )
}

/** História výkazu: kto, kedy a čo. */
export function ReportHistory({ log }: { log: ReportLogEntry[] }) {
  if (!log.length) return null
  return (
    <section className="rounded-2xl bg-white border border-blue/10 p-6">
      <h3 className="text-xs font-black uppercase tracking-widest text-mute mb-3">História</h3>
      <ol className="space-y-3">
        {log.map((l) => (
          <li key={l.id} className="text-sm">
            <p>
              <b className="text-ink">{LOG_TEXT[l.action] ?? l.action}</b>
              <span className="text-mute"> · {formatDateTime(l.created_at)}{l.user_name && ` · ${l.user_name}`}</span>
            </p>
            {l.note && <p className="text-ink/80 whitespace-pre-line">{l.note}</p>}
            {l.changes && Object.keys(l.changes).length > 0 && (
              <ul className="text-mute mt-1 space-y-0.5">
                {Object.entries(l.changes).map(([id, [from, to]]) => {
                  const q = QUESTION_BY_ID.get(id)
                  return q ? <li key={id}>{q.label}: {answerText(q, from)} → <b className="text-ink">{answerText(q, to)}</b></li> : null
                })}
              </ul>
            )}
          </li>
        ))}
      </ol>
    </section>
  )
}
