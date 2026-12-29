import { createHash, createHmac, timingSafeEqual } from 'node:crypto'
import type { SupabaseClient, User } from '@supabase/supabase-js'
import { serviceDb } from '@/lib/parishes/access'
import { getUserAccess } from '@/lib/auth'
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

const joined = async (filter: { id: string } | { or: string }): Promise<(MyForm & { hash: string | null })[]> => {
  const q = serviceDb().from('clergy_form_recipients').select(`${RECIPIENT_COLS}, document_hash, clergy_forms!inner(${FORM_COLS})`)
  const { data, error } = await ('id' in filter ? q.eq('id', filter.id) : q.or(filter.or))
  if (error) console.error('[tlaciva] načítanie:', error.message)
  return ((data ?? []) as unknown as (Recipient & { document_hash: string | null; clergy_forms: ClergyForm })[]).map(({ clergy_forms: form, document_hash: hash, ...recipient }) => ({ form, recipient, hash }))
}
/** Úrad: v náhľade len určení administrátori. */
const officeSees = (form: ClergyForm, userId: string) => form.status !== 'preview' || form.preview_users.includes(userId)

/** Listy v karte kňaza (register) vrátane skúšobného listu jeho účtu. Volajúci overil view_clergy. */
export async function listClergyForms(clergyId: string, viewerId: string): Promise<MyForm[]> {
  const { data: c } = await serviceDb().from('clergy').select('auth_user_id').eq('id', clergyId).maybeSingle()
  const list = await joined({ or: `clergy_id.eq.${clergyId}${c?.auth_user_id ? `,test_user.eq.${c.auth_user_id}` : ''}` })
  return list.filter((x) => officeSees(x.form, viewerId)).sort((a, b) => b.form.year - a.form.year)
}

/** List na tlač: kňaz svoj vlastný (aj so zapísanými dátumami omší), úrad ktorýkoľvek, ale bez dátumov. */
export async function getPrintableForm(user: Pick<User, 'id'>, recipientId: string) {
  const mine = (await listMyForms(user)).some((x) => x.recipient.id === recipientId)
  const [item] = await joined({ id: recipientId })
  if (!item) return null
  if (mine) {
    const { data } = await serviceDb().from('clergy_form_dates').select('position, served_on').eq('recipient_id', recipientId)
    return { ...item, served: new Map((data ?? []).map((d) => [d.position as number, d.served_on as string])) }
  }
  const access = await getUserAccess(user.id)
  const office = access.isAdmin || access.permissions.includes('manage_clergy_forms') || access.permissions.includes('view_clergy')
  return office && officeSees(item.form, user.id) ? { ...item, served: new Map<number, string>() } : null
}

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
