'use client'

import { useState } from 'react'
import { startConfirmation } from '@/app/(shared)/knazska-zona/tlaciva/actions'
import type { Purpose } from '@/lib/clergy-forms/types'

export default function ConfirmButton({ slug, purpose, hint }: { slug: string; purpose: Purpose; hint: string }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const onClick = async () => {
    setBusy(true)
    setError(null)
    try {
      const res = await startConfirmation(slug, purpose)
      if (res.success) return window.location.assign(res.url)
      setError(res.error)
    } catch {
      setError('Overenie sa nepodarilo spustiť. Obnovte stránku a skúste to znova.')
    }
    setBusy(false)
  }
  return (
    <div className="mt-5">
      <button type="button" onClick={onClick} disabled={busy} className="w-full sm:w-auto px-8 py-4 rounded-xl bg-blue text-white font-extrabold hover:bg-blue/90 disabled:opacity-60 cursor-pointer">
        {busy ? 'Otváram Google…' : 'Potvrdiť cez Google'}
      </button>
      <p className="mt-3 text-sm text-mute">{hint}</p>
      {error && <p role="alert" className="mt-3 text-sm font-bold text-red-700">{error}</p>}
    </div>
  )
}
