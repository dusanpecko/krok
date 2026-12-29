'use server'

import { randomBytes } from 'node:crypto'
import { cookies, headers } from 'next/headers'
import { revalidatePath } from 'next/cache'
import { getSessionUser } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { serviceDb } from '@/lib/parishes/access'
import { CONFIRM_COOKIE, CONFIRM_TTL, confirmReturnPath, documentHash, getMyForm, sealIntent } from '@/lib/clergy-forms/server'
import { buildDocument, canFulfil, canPledge, formHref, type Purpose } from '@/lib/clergy-forms/types'

type Result<T = object> = ({ success: true } & T) | { success: false; error: string }

/** Kliknutie na „Potvrdiť cez Google“: zapamätá si, čo sa potvrdzuje, a vráti adresu Googlu. */
export async function startConfirmation(slug: string, purpose: Purpose): Promise<Result<{ url: string }>> {
  const user = await getSessionUser()
  const mine = user && (await getMyForm(user, slug))
  if (!user || !mine) return { success: false, error: 'K tomuto listu nemáte prístup. Prihláste sa znova.' }
  const { form, recipient } = mine
  const fulfil = purpose === 'fulfil'
  if (fulfil ? !canFulfil(form, recipient) : !canPledge(form, recipient)) return { success: false, error: 'Tento list už nie je potrebné potvrdiť. Obnovte stránku.' }

  const nonce = randomBytes(16).toString('base64url')
  const h = await headers()
  const origin = `${h.get('x-forwarded-proto') ?? 'http'}://${h.get('host')}`
  const supabase = await createClient()
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: `${origin}/auth/callback?redirect=${encodeURIComponent(confirmReturnPath({ slug, nonce }))}`,
      skipBrowserRedirect: true,
      queryParams: { prompt: 'select_account', ...(user.email ? { login_hint: user.email } : {}), ...(recipient.test_user ? {} : { hd: 'dcza.sk' }) },
    },
  })
  if (error || !data.url) return { success: false, error: 'Overenie cez Google sa nepodarilo spustiť. Skúste to znova.' }

  const intent = { slug, recipient: recipient.id, user: user.id, hash: documentHash(buildDocument(form, recipient)), purpose: fulfil ? ('fulfil' as const) : ('pledge' as const), exp: Math.floor(Date.now() / 1000) + CONFIRM_TTL, nonce }
  ;(await cookies()).set(CONFIRM_COOKIE, sealIntent(intent), { httpOnly: true, sameSite: 'lax', secure: origin.startsWith('https'), path: '/auth', maxAge: CONFIRM_TTL })
  return { success: true, url: data.url }
}

/** Súkromný zoznam dátumov (úrad ho nevidí). Prázdne riadky sa vynechajú, poradie ostáva. */
export async function saveServedDates(slug: string, input: unknown): Promise<Result> {
  const user = await getSessionUser()
  const mine = user && (await getMyForm(user, slug))
  if (!mine) return { success: false, error: 'K tomuto listu nemáte prístup. Prihláste sa znova.' }
  const { form, recipient } = mine
  const count = form.variants[recipient.variant].count
  const list = Array.isArray(input) ? input.slice(0, count).map((d) => (typeof d === 'string' ? d : '')) : []
  const valid = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && Number(d.slice(0, 4)) === form.year && !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().startsWith(d)
  if (list.some((d) => d && !valid(d))) return { success: false, error: `Dátumy musia byť v roku ${form.year}.` }
  const rows = list.flatMap((served_on, i) => (served_on ? [{ recipient_id: recipient.id, position: i + 1, served_on }] : []))
  const empty = Array.from({ length: count }, (_, i) => i + 1).filter((p) => !rows.some((r) => r.position === p))
  const db = serviceDb()
  const results = await Promise.all([
    rows.length ? db.from('clergy_form_dates').upsert(rows) : null,
    empty.length ? db.from('clergy_form_dates').delete().eq('recipient_id', recipient.id).in('position', empty) : null,
  ])
  if (results.some((r) => r?.error)) return { success: false, error: 'Dátumy sa nepodarilo uložiť.' }
  revalidatePath(formHref(slug))
  return { success: true }
}
