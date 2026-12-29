import { Printer } from 'lucide-react'
import { btnSecondary, cardCls, SectionTitle } from '@/components/admin/projects/ui'
import type { MyForm } from '@/lib/clergy-forms/server'
import { formatDateTime, formatDay, printHref } from '@/lib/clergy-forms/types'

/** Karta kňaza → listy na potvrdenie (083): čo a kedy kňaz potvrdil, s tlačou dokladu. */
export default function LettersTab({ letters }: { letters: MyForm[] }) {
  return (
    <div className={cardCls}>
      <SectionTitle title="Listy na potvrdenie" />
      <ul className="divide-y divide-gray-100">
        {letters.map(({ form, recipient: r }) => (
          <li key={r.id} className="flex flex-wrap items-center gap-4 py-4">
            <div className="flex-1 min-w-[240px]">
              <p className="font-bold text-gray-900">
                {form.title}
                {form.status === 'preview' && <span className="ml-2 text-xs text-amber-700">{r.test_user ? 'skúšobný list' : 'ešte nesprístupnený'}</span>}
              </p>
              <p className="text-sm text-gray-500">
                Prot. č. {form.variants[r.variant].ref_no || 'zatiaľ nezadané'} · {form.variants[r.variant].count} sv. omší
              </p>
              {r.confirmed_at ? (
                <p className="mt-1 text-sm font-bold text-green-700">
                  ✓ {r.confirmed_via === 'google' ? `Potvrdené cez Google ${formatDateTime(r.confirmed_at)} · ${r.confirmed_email}` : `Papierová návratka, zapísaná ${formatDateTime(r.confirmed_at)}`}
                </p>
              ) : (
                <p className="mt-1 text-sm text-gray-600">Nepotvrdené · termín {formatDay(form.deadline)}</p>
              )}
              {r.fulfilled_at && <p className="text-sm font-bold text-green-700">✓ Odslúžené, potvrdené {formatDateTime(r.fulfilled_at)}</p>}
            </div>
            <a href={printHref(r.id)} target="_blank" rel="noopener" className={btnSecondary}>
              <Printer size={15} /> Vytlačiť
            </a>
          </li>
        ))}
      </ul>
    </div>
  )
}
