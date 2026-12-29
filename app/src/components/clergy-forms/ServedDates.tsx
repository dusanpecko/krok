'use client'

import { useState, useTransition } from 'react'
import { saveServedDates } from '@/app/(shared)/knazska-zona/tlaciva/actions'

/** Zoznam dátumov pre vlastnú potrebu kňaza (namiesto lístka v intenčnej knihe). */
export default function ServedDates({ slug, year, initial }: { slug: string; year: number; initial: string[] }) {
  const [dates, setDates] = useState(initial)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [pending, start] = useTransition()
  const save = () =>
    start(async () => {
      try {
        const res = await saveServedDates(slug, dates)
        setMsg(res.success ? { ok: true, text: 'Dátumy sú uložené.' } : { ok: false, text: res.error })
      } catch {
        setMsg({ ok: false, text: 'Dátumy sa nepodarilo uložiť. Skúste to znova.' })
      }
    })
  return (
    <details className="mt-6 rounded-2xl bg-white border border-blue/10 p-6" open={initial.some(Boolean)}>
      <summary className="font-extrabold cursor-pointer">
        Dátumy odslúžených svätých omší <span className="font-normal text-mute">({dates.filter(Boolean).length} z {dates.length})</span>
      </summary>
      <p className="mt-2 text-sm text-mute">Nepovinné, len pre Vašu potrebu. Biskupskému úradu sa tento zoznam nezobrazuje.</p>
      <ol className="mt-4 grid sm:grid-cols-2 gap-x-6 gap-y-2">
        {dates.map((d, i) => (
          <li key={i} className="flex items-center gap-3">
            <span className="w-7 text-right text-sm text-mute tabular-nums">{i + 1}.</span>
            <input
              type="date"
              aria-label={`Dátum ${i + 1}. svätej omše`}
              value={d}
              min={`${year}-01-01`}
              max={`${year}-12-31`}
              onChange={(e) => {
                setMsg(null)
                setDates(dates.map((x, j) => (j === i ? e.target.value : x)))
              }}
              className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-blue/15 bg-white"
            />
          </li>
        ))}
      </ol>
      <div className="mt-4 flex flex-wrap items-center gap-4">
        <button type="button" onClick={save} disabled={pending} className="px-6 py-3 rounded-xl bg-blue text-white font-extrabold text-sm hover:bg-blue/90 disabled:opacity-60 cursor-pointer">
          Uložiť dátumy
        </button>
        {msg && <p role="status" className={`text-sm font-bold ${msg.ok ? 'text-green-800' : 'text-red-700'}`}>{msg.text}</p>}
      </div>
    </details>
  )
}
