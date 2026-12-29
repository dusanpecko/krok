import { cache } from 'react'
import Link from 'next/link'
import { ArrowRight, FileCheck2, MailWarning } from 'lucide-react'
import { getSessionUser } from '@/lib/auth'
import { listMyForms } from '@/lib/clergy-forms/server'
import { canPledge, formHref, formatDay, needsAction } from '@/lib/clergy-forms/types'

const mine = cache(async () => {
  const user = await getSessionUser()
  return user ? listMyForms(user) : []
})

/** Upozornenie v kňazskej zóne, kým kňaz list nepotvrdí (083). */
export async function ZoneFormNotice() {
  const todo = (await mine()).filter(needsAction)
  if (!todo.length) return null
  const { form, recipient } = todo[0]
  return (
    <Link href={todo.length === 1 ? formHref(form.slug) : '/knazska-zona/tlaciva'} className="group mb-8 flex items-center gap-4 rounded-2xl bg-blue text-white p-5 shadow-lg hover:bg-blue/90 transition-colors">
      <span className="rounded-full bg-white p-2.5 text-blue shrink-0">
        <MailWarning size={26} />
      </span>
      <span className="flex-1 min-w-0">
        <span className="block font-extrabold text-lg leading-snug">{todo.length === 1 ? 'Potvrďte list' : `Listy na potvrdenie: ${todo.length}`}</span>
        <span className="block text-sm text-white/90">
          {form.title}
          {canPledge(form, recipient) && ` · do ${formatDay(form.deadline)}`}
        </span>
      </span>
      <ArrowRight size={22} className="shrink-0 group-hover:translate-x-1 transition-transform" />
    </Link>
  )
}

export async function ZoneFormLink() {
  if (!(await mine()).length) return null
  return (
    <Link href="/knazska-zona/tlaciva" className="inline-flex items-center gap-1.5 font-bold text-blue hover:underline">
      <FileCheck2 size={14} /> Listy na potvrdenie
    </Link>
  )
}
