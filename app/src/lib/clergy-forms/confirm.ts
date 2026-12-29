import { after } from 'next/server'
import type { Session, User } from '@supabase/supabase-js'
import { serviceDb } from '@/lib/parishes/access'
import { sendTemplateEmail } from '@/lib/email/send'
import { documentHash, getMyForm, writeFormLog, type ConfirmIntent } from './server'
import { buildDocument, canFulfil, canPledge, formHref, formatDateTime, formatDay, fulfilStatement, type ClergyForm } from './types'

const DOMAIN = '@dcza.sk'

export type ConfirmResult = 'ok' | 'zrusene' | 'ucet' | 'vyprsane' | 'chyba'

/**
 * Zápis potvrdenia po návrate z Googlu. Volá sa len z /auth/callback s čerstvo vymeneným kódom:
 * provider_token má session iba hneď po prihlásení cez Google (nie po hesle či odkaze z e-mailu).
 * Google nevie vynútiť nové zadanie hesla – potvrdenie dokazuje prístup k účtu, nie viac.
 */
export async function completeConfirmation(intent: ConfirmIntent, session: Session, user: User, origin: string): Promise<ConfirmResult> {
  if (user.id !== intent.user) return 'ucet'
  if (!session.provider_token) return 'zrusene'
  if (Date.now() > intent.exp * 1000) return 'vyprsane'

  const db = serviceDb()
  const [mine, { data: full }] = await Promise.all([getMyForm(user, intent.slug), db.auth.admin.getUserById(user.id)])
  if (!mine || mine.recipient.id !== intent.recipient) return 'chyba'
  const { form, recipient } = mine
  const google = full.user?.identities?.find((i) => i.provider === 'google')
  const email = String(google?.identity_data?.email ?? '').toLowerCase()
  if (!google || !email || (!recipient.test_user && !email.endsWith(DOMAIN))) return 'ucet'

  const doc = buildDocument(form, recipient)
  const hash = documentHash(doc)
  if (hash !== intent.hash) return 'vyprsane'
  const now = new Date().toISOString()
  const pledge = intent.purpose === 'pledge'
  if (pledge ? !canPledge(form, recipient) : !canFulfil(form, recipient)) return (pledge ? recipient.confirmed_at : recipient.fulfilled_at) ? 'ok' : 'chyba'

  const update = pledge
    ? { confirmed_at: now, confirmed_via: 'google', confirmed_email: email, google_sub: String(google.identity_data?.sub ?? google.id), document: doc, document_hash: hash }
    : { fulfilled_at: now, fulfilled_via: 'google', fulfilled_email: email }
  // dvojité kliknutie: zapíše sa len prvé
  const { data: saved, error } = await db.from('clergy_form_recipients').update(update).eq('id', recipient.id).is(pledge ? 'confirmed_at' : 'fulfilled_at', null).select('id').maybeSingle()
  if (error) {
    console.error('[tlaciva] potvrdenie:', error.message)
    return 'chyba'
  }
  if (!saved) return 'ok'

  const statement = pledge ? doc.pledge : fulfilStatement(form, recipient)
  await writeFormLog(db, {
    form_id: form.id,
    recipient_id: recipient.id,
    recipient_name: recipient.full_name,
    action: pledge ? 'confirm' : 'fulfil',
    user_id: user.id,
    user_name: recipient.full_name,
    detail: { email, google_sub: google.identity_data?.sub ?? google.id, statement, document_hash: hash },
  })
  after(() =>
    sendTemplateEmail({
      templateKey: 'clergy_form_confirmed',
      to: email,
      variables: { ...recipientVariables(form, recipient), email, statement, confirmed_at: formatDateTime(now), form_url: origin + formHref(form.slug) },
    }),
  )
  return 'ok'
}

export const recipientVariables = (form: ClergyForm, r: { salutation: string; full_name: string }) => ({
  salutation: r.salutation,
  full_name: r.full_name,
  form_title: form.title,
  deadline: formatDay(form.deadline),
})
