'use server'

import { revalidatePath } from 'next/cache'
import * as ExcelJS from 'exceljs'
import type { SupabaseClient } from '@supabase/supabase-js'
import { ForbiddenError, requirePermission } from '@/lib/auth'
import { serviceDb } from '@/lib/parishes/access'
import { reportUserName } from '@/lib/annual-report/server'
import { sendTemplateEmail } from '@/lib/email/send'
import { siteBaseUrl } from '@/lib/site-server'
import { FORM_COLS, RECIPIENT_COLS, documentHash, writeFormLog } from '@/lib/clergy-forms/server'
import { recipientVariables } from '@/lib/clergy-forms/confirm'
import { buildDocument, formHref, formatDateTime, formatDay, type ClergyForm, type Purpose, type Recipient } from '@/lib/clergy-forms/types'

/** Tlačivá pre kňazov – prehľad potvrdení, papierové návratky, e-maily a export (biskupský úrad). */

const PERM = 'manage_clergy_forms'
const PATH = '/admin/tlaciva'

type Result<T = object> = ({ success: true } & T) | { success: false; error: string }

const isVisible = (f: ClergyForm, userId: string) => f.status !== 'preview' || f.preview_users.includes(userId)

async function requireForms(id?: string) {
  const { user } = await requirePermission(PERM)
  const db = serviceDb()
  const { data, error } = await db.from('clergy_forms').select(FORM_COLS).order('year', { ascending: false }).order('created_at', { ascending: false })
  if (error) console.error('[tlaciva] zoznam:', error.message)
  const forms = ((data ?? []) as unknown as ClergyForm[]).filter((f) => isVisible(f, user.id))
  const form = id ? forms.find((f) => f.id === id) : forms[0]
  if (!form) throw new ForbiddenError()
  return { user, db, forms, form, name: await reportUserName(db, user) }
}

type ClergyInfo = { id: string; work_email: string | null; auth_user_id: string | null }

async function loadRecipients(db: SupabaseClient, formId: string) {
  const { data, error } = await db.from('clergy_form_recipients').select(`${RECIPIENT_COLS}, clergy(id, work_email, auth_user_id)`).eq('form_id', formId)
  if (error) throw new Error(error.message)
  const list = data as unknown as (Recipient & { clergy: ClergyInfo | null })[]
  return list.sort((a, b) => a.last_name.localeCompare(b.last_name, 'sk') || a.full_name.localeCompare(b.full_name, 'sk'))
}

/** Bez znenia listu a bez dátumov omší – tie sú len pre kňaza. */
export type RecipientRow = Omit<Recipient, 'document' | 'form_id' | 'clergy_id' | 'test_user'> & { test: boolean; email: string | null; has_account: boolean }

export interface FormsOverview {
  form: ClergyForm
  forms: { id: string; title: string }[]
  rows: RecipientRow[]
}

export async function getFormsOverview(id?: string): Promise<FormsOverview> {
  const { db, form, forms } = await requireForms(id)
  const rows = (await loadRecipients(db, form.id)).map((r): RecipientRow => ({
    id: r.id, variant: r.variant, full_name: r.full_name, last_name: r.last_name, salutation: r.salutation, role_text: r.role_text, parish_text: r.parish_text, deanery_text: r.deanery_text,
    invited_at: r.invited_at, reminded_at: r.reminded_at, confirmed_at: r.confirmed_at, confirmed_via: r.confirmed_via, confirmed_email: r.confirmed_email,
    fulfilled_at: r.fulfilled_at, fulfilled_via: r.fulfilled_via, fulfilled_email: r.fulfilled_email,
    test: !!r.test_user, email: r.clergy?.work_email ?? null, has_account: !!r.test_user || !!r.clergy?.auth_user_id,
  }))
  return { form, forms: forms.map((f) => ({ id: f.id, title: f.title })), rows }
}

/** Papierová návratka: zapíše alebo zruší úrad. Potvrdenie kňaza cez Google sa zrušiť nedá. */
export async function setPaper(formId: string, recipientId: string, purpose: Purpose, received: boolean): Promise<Result> {
  const { user, db, form, name } = await requireForms(formId)
  const r = (await loadRecipients(db, form.id)).find((x) => x.id === recipientId)
  if (!r) return { success: false, error: 'Kňaz už v zozname nie je. Obnovte stránku.' }
  if (purpose === 'fulfil' && received && !r.confirmed_at) return { success: false, error: 'Najprv musí byť potvrdený záväzok.' }
  if (purpose === 'pledge' && !received && r.fulfilled_at) return { success: false, error: 'Najprv zrušte potvrdenie o odslúžení.' }
  const now = new Date().toISOString()
  const doc = buildDocument(form, r)
  const [at, via] = purpose === 'pledge' ? ['confirmed_at', 'confirmed_via'] : ['fulfilled_at', 'fulfilled_via']
  const snapshot = purpose === 'pledge' ? { document: received ? doc : null, document_hash: received ? documentHash(doc) : null } : {}
  const q = db.from('clergy_form_recipients').update({ [at]: received ? now : null, [via]: received ? 'paper' : null, ...snapshot }).eq('id', r.id)
  const { data, error } = await (received ? q.is(at, null) : q.eq(via, 'paper')).select('id').maybeSingle()
  if (error || !data) return { success: false, error: 'Stav sa medzitým zmenil. Obnovte stránku.' }
  await writeFormLog(db, { form_id: form.id, recipient_id: r.id, recipient_name: r.full_name, action: received ? 'paper' : 'cancel', user_id: user.id, user_name: name, detail: { purpose } })
  revalidatePath(PATH)
  return { success: true }
}

export async function addRecipient(formId: string, input: { email: string; variant: string }): Promise<Result<{ name: string }>> {
  const { user, db, form, name } = await requireForms(formId)
  const email = String(input.email ?? '').trim().toLowerCase()
  if (!form.variants[input.variant]) return { success: false, error: 'Vyberte skupinu.' }
  const { data: c } = await db.from('clergy').select('id, first_name, last_name, title_before, title_after, salutation').eq('work_email', email).eq('category', 'priest').eq('status', 'active').maybeSingle()
  if (!email || !c) return { success: false, error: 'Aktívneho kňaza s týmto pracovným e-mailom register nepozná.' }
  const { data: asg } = await db.from('clergy_assignments').select('role, is_primary, parishes(name, deaneries(name))').eq('clergy_id', c.id).eq('kind', 'parish').is('date_to', null).is('year_to', null).order('is_primary', { ascending: false }).limit(1).maybeSingle()
  const parish = asg?.parishes as unknown as { name: string; deaneries: { name: string } | null } | null
  const full_name = [c.title_before, c.first_name, c.last_name].filter(Boolean).join(' ') + (c.title_after ? `, ${c.title_after}` : '')
  const { data, error } = await db
    .from('clergy_form_recipients')
    .insert({ form_id: form.id, clergy_id: c.id, variant: input.variant, full_name, last_name: c.last_name, salutation: c.salutation ?? '', role_text: asg?.role ?? null, parish_text: parish?.name ?? null, deanery_text: parish?.deaneries?.name ?? null })
    .select('id')
    .single()
  if (error) return { success: false, error: error.code === '23505' ? `${full_name} už v zozname je.` : 'Kňaza sa nepodarilo pridať.' }
  await writeFormLog(db, { form_id: form.id, recipient_id: data.id, recipient_name: full_name, action: 'add', user_id: user.id, user_name: name, detail: { variant: input.variant } })
  revalidatePath(PATH)
  return { success: true, name: full_name }
}

export async function removeRecipient(formId: string, recipientId: string): Promise<Result> {
  const { user, db, form, name } = await requireForms(formId)
  const { data } = await db.from('clergy_form_recipients').delete().eq('id', recipientId).eq('form_id', form.id).is('confirmed_at', null).is('test_user', null).select('full_name').maybeSingle()
  if (!data) return { success: false, error: 'Odstrániť sa dá len kňaz, ktorý ešte nepotvrdil.' }
  await writeFormLog(db, { form_id: form.id, recipient_name: data.full_name, action: 'remove', user_id: user.id, user_name: name })
  revalidatePath(PATH)
  return { success: true }
}

/** Texty listu sa dajú meniť len v náhľade – potom by kňazi potvrdzovali rôzne znenia. */
export async function saveForm(formId: string, input: { deadline: string; closed: boolean; askFulfilment: boolean; letters: Record<string, { letter: string; pledge: string }> }): Promise<Result> {
  const { user, db, form, name } = await requireForms(formId)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.deadline)) return { success: false, error: 'Zadajte termín.' }
  const preview = form.status === 'preview'
  const variants = structuredClone(form.variants)
  if (preview)
    for (const [key, v] of Object.entries(variants)) {
      const t = input.letters?.[key]
      if (!t?.letter?.trim() || !t?.pledge?.trim()) return { success: false, error: 'List ani znenie potvrdenia nemôžu byť prázdne.' }
      v.letter = t.letter.trim()
      v.pledge = t.pledge.trim()
    }
  const status = preview ? 'preview' : input.closed ? 'closed' : 'open'
  const { data, error } = await db.from('clergy_forms').update({ deadline: input.deadline, status, ask_fulfilment: !!input.askFulfilment, variants }).eq('id', form.id).eq('status', form.status).select('id').maybeSingle()
  if (error || !data) return { success: false, error: 'Nastavenie sa nepodarilo uložiť. Obnovte stránku.' }
  await writeFormLog(db, { form_id: form.id, action: 'settings', user_id: user.id, user_name: name, detail: { deadline: input.deadline, status, ask_fulfilment: !!input.askFulfilment } })
  revalidatePath(PATH)
  return { success: true }
}

/** Sprístupní list kňazom a zmaže skúšobných príjemcov. E-maily sa neposielajú – na to je samostatné tlačidlo. */
export async function openForm(formId: string): Promise<Result> {
  const { user, db, form, name } = await requireForms(formId)
  if (!(await loadRecipients(db, form.id)).some((r) => r.clergy_id)) return { success: false, error: 'Zoznam kňazov je prázdny.' }
  const { data, error } = await db.from('clergy_forms').update({ status: 'open', opened_at: new Date().toISOString() }).eq('id', form.id).eq('status', 'preview').select('id').maybeSingle()
  if (error || !data) return { success: false, error: 'List sa nepodarilo sprístupniť. Obnovte stránku.' }
  const { error: delError } = await db.from('clergy_form_recipients').delete().eq('form_id', form.id).not('test_user', 'is', null)
  await writeFormLog(db, { form_id: form.id, action: 'open', user_id: user.id, user_name: name })
  revalidatePath(PATH)
  return delError ? { success: false, error: 'List je sprístupnený, ale skúšobných príjemcov sa nepodarilo zmazať.' } : { success: true }
}

const waitsFor = (form: ClergyForm, r: Pick<Recipient, 'confirmed_at' | 'fulfilled_at'>) => !r.confirmed_at || (form.ask_fulfilment && !r.fulfilled_at)

/** invite = kto pozvánku ešte nedostal (dá sa bezpečne zopakovať); reminder = všetci, čo nepotvrdili. */
export async function sendFormEmails(formId: string, kind: 'invite' | 'reminder'): Promise<Result<{ sent: number; failed: number; without: string[] }>> {
  const { db, form } = await requireForms(formId)
  if (form.status !== 'open') return { success: false, error: 'E-maily sa dajú poslať až po sprístupnení kňazom.' }
  const list = (await loadRecipients(db, form.id)).filter((r) => r.clergy_id && (kind === 'invite' ? !r.confirmed_at && !r.invited_at : waitsFor(form, r)))
  const form_url = `${siteBaseUrl('dcza')}/prihlasenie?redirect=${encodeURIComponent(formHref(form.slug))}`
  let sent = 0
  let failed = 0
  const without: string[] = []
  for (let i = 0; i < list.length; i += 5) {
    await Promise.all(
      list.slice(i, i + 5).map(async (r) => {
        const email = r.clergy?.work_email
        // bez účtu by sa kňaz k listu neprihlásil – úrad mu musí najprv dať prístup
        if (!email || !r.clergy?.auth_user_id) return void without.push(r.full_name)
        const res = await sendTemplateEmail({ templateKey: kind === 'invite' ? 'clergy_form_invite' : 'clergy_form_reminder', to: email, variables: { ...recipientVariables(form, r), email, form_url } })
        if (!res.success) return void failed++
        sent++
        await db.from('clergy_form_recipients').update({ [kind === 'invite' ? 'invited_at' : 'reminded_at']: new Date().toISOString() }).eq('id', r.id)
      }),
    )
  }
  revalidatePath(PATH)
  return { success: true, sent, failed, without }
}

export async function exportFormXlsx(formId: string): Promise<Result<{ fileName: string; base64: string }>> {
  const { db, form } = await requireForms(formId)
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet(String(form.year), { views: [{ state: 'frozen', ySplit: 2 }] })
  ws.addRow([form.title]).font = { bold: true, size: 13 }
  ws.addRow(['Priezvisko', 'Meno a tituly', 'Funkcia', 'Farnosť', 'Dekanát', 'Počet sv. omší', 'Potvrdené', 'Spôsob', 'Účet', 'Odslúžené']).font = { bold: true }
  const via = { google: 'Google', paper: 'papierová návratka' }
  for (const r of (await loadRecipients(db, form.id)).filter((x) => x.clergy_id))
    ws.addRow([r.last_name, r.full_name, r.role_text, r.parish_text, r.deanery_text, form.variants[r.variant]?.count, r.confirmed_at ? formatDateTime(r.confirmed_at) : 'nie', r.confirmed_via ? via[r.confirmed_via] : '', r.confirmed_email ?? '', r.fulfilled_at ? formatDateTime(r.fulfilled_at) : ''])
  ;[18, 32, 24, 34, 22, 14, 20, 20, 32, 20].forEach((w, i) => (ws.getColumn(i + 1).width = w))
  ws.addRow([])
  ws.addRow([`Termín: ${formatDay(form.deadline)}`])
  return { success: true, fileName: `${form.slug}.xlsx`, base64: Buffer.from(await wb.xlsx.writeBuffer()).toString('base64') }
}
