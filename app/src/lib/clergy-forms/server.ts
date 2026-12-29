import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import type { SupabaseClient, User } from '@supabase/supabase-js'
import { serviceDb } from '@/lib/parishes/access'
import { ZONE_STATUSES } from '@/lib/clergy-zone/access'
import { formHref, type ClergyForm, type FormDocument, type Purpose, type Recipient } from './types'

export const FORM_COLS = 'id, slug, year, title, letter_date, signed_by, deadline, status, preview_users, variants, ask_fulfilment'
export const RECIPIENT_COLS =
  'id, form_id, clergy_id, test_user, variant, full_name, last_name, salutation, role_text, parish_text, deanery_text, invited_at, reminded_at, confirmed_at, confirmed_via, confirmed_email, document, fulfilled_at, fulfilled_via, fulfilled_email'

export type MyForm = { form: ClergyForm; recipient: Recipient }

/**
 * Tlačivá prihláseného kňaza. Podľa väzby register ↔ účet, nie podľa e-mailu.
 * V náhľade ich vidí len skúšobný príjemca, po sprístupnení len skutoční kňazi.
 */
export async function listMyForms(user: Pick<User, 'id'>): Promise<MyForm[]> {
  const db = serviceDb()
  const { data: clergy } = await db.from('clergy').select('id').eq('auth_user_id', user.id).in('status', ZONE_STATUSES as unknown as string[]).maybeSingle()
  const own = `test_user.eq.${user.id}${clergy ? `,clergy_id.eq.${clergy.id}` : ''}`
  const { data, error } = await db.from('clergy_form_recipients').select(`${RECIPIENT_COLS}, clergy_forms!inner(${FORM_COLS})`).or(own)
  if (error) {
    console.error('[tlaciva] načítanie:', error.message)
    return []
  }
  return (data as unknown as (Recipient & { clergy_forms: ClergyForm })[])
    .map(({ clergy_forms: form, ...recipient }) => ({ form, recipient }))
    .filter(({ form, recipient }) => (form.status === 'preview') === !!recipient.test_user)
    .sort((a, b) => b.form.year - a.form.year)
}

export const getMyForm = async (user: Pick<User, 'id'>, slug: string) => (await listMyForms(user)).find((x) => x.form.slug === slug) ?? null

export const documentHash = (d: FormDocument) =>
  createHash('sha256').update(JSON.stringify([d.title, d.ref_no, d.letter_date, d.addressee, d.letter, d.signed_by, d.pledge])).digest('hex')

export async function writeFormLog(
  db: SupabaseClient,
  entry: { form_id: string; recipient_id?: string | null; recipient_name?: string | null; action: string; user_id: string; user_name: string; detail?: unknown },
) {
  const { error } = await db.from('clergy_form_log').insert(entry)
  if (error) console.error('[tlaciva] história:', error.message)
}

// ── zámer potvrdiť: podpísaná cookie medzi kliknutím a návratom z Googlu ──────────────────

export const CONFIRM_COOKIE = 'krok_potvrdenie'
export const CONFIRM_TTL = 10 * 60

export interface ConfirmIntent {
  slug: string
  recipient: string
  user: string
  hash: string
  purpose: Purpose
  exp: number
  /** je aj v adrese návratu – obyčajné prihlásenie s odkazom na list tak nikdy nič nepotvrdí */
  nonce: string
}

export const confirmReturnPath = (i: Pick<ConfirmIntent, 'slug' | 'nonce'>) => `${formHref(i.slug)}?potvrdit=${i.nonce}`

const sign = (payload: string) => createHmac('sha256', process.env.SUPABASE_SERVICE_ROLE_KEY!).update(`clergy-form-confirm:${payload}`).digest('base64url')

export function sealIntent(i: ConfirmIntent): string {
  const payload = Buffer.from(JSON.stringify(i)).toString('base64url')
  return `${payload}.${sign(payload)}`
}

export function openIntent(value: string | undefined): ConfirmIntent | null {
  const [payload, mac] = (value ?? '').split('.')
  if (!payload || !mac) return null
  const a = Buffer.from(mac)
  const b = Buffer.from(sign(payload))
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null
  return JSON.parse(Buffer.from(payload, 'base64url').toString()) as ConfirmIntent
}
