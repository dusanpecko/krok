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
import { buildDocument, formHref, formatDateTime, formatDay, todaySk, type ClergyForm, type Purpose, type Recipient } from '@/lib/clergy-forms/types'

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
  /** čo sa zmenilo oproti minulému roku – kým je tlačivo v náhľade */
  prepared: { left: string[]; moved: string[]; missing: string[] } | null
}

export async function getFormsOverview(id?: string): Promise<FormsOverview> {
  const { db, form, forms } = await requireForms(id)
  const rows = (await loadRecipients(db, form.id)).map((r): RecipientRow => ({
    id: r.id, variant: r.variant, full_name: r.full_name, last_name: r.last_name, salutation: r.salutation, role_text: r.role_text, parish_text: r.parish_text, deanery_text: r.deanery_text,
    invited_at: r.invited_at, reminded_at: r.reminded_at, confirmed_at: r.confirmed_at, confirmed_via: r.confirmed_via, confirmed_email: r.confirmed_email,
    fulfilled_at: r.fulfilled_at, fulfilled_via: r.fulfilled_via, fulfilled_email: r.fulfilled_email,
    test: !!r.test_user, email: r.clergy?.work_email ?? null, has_account: !!r.test_user || !!r.clergy?.auth_user_id,
  }))
  const { data: created } = form.status === 'preview' ? await db.from('clergy_form_log').select('detail').eq('form_id', form.id).eq('action', 'create').limit(1).maybeSingle() : { data: null }
  return { form, forms: forms.map((f) => ({ id: f.id, title: f.title })), rows, prepared: (created?.detail as FormsOverview['prepared']) ?? null }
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

type Register = { clergy_id: string; full_name: string; last_name: string; salutation: string; role_text: string | null; parish_text: string | null; deanery_text: string | null; email: string; diocesan: boolean }

/** Aktívni kňazi z registra s hlavným pôsobením vo farnosti – údaje, ktoré sa odpíšu do zoznamu. */
async function loadRegister(db: SupabaseClient): Promise<Register[]> {
  const [{ data: clergy, error }, { data: asg, error: asgError }] = await Promise.all([
    db.from('clergy').select('id, first_name, last_name, title_before, title_after, salutation, work_email, religious_order_id').eq('category', 'priest').eq('status', 'active').limit(1000),
    db.from('clergy_assignments').select('clergy_id, role, is_primary, parishes(name, deaneries(name))').eq('kind', 'parish').is('date_to', null).is('year_to', null).order('is_primary', { ascending: false }).limit(1000),
  ])
  if (error || asgError) throw new Error((error ?? asgError)!.message)
  const main = new Map<string, { role: string; parish: { name: string; deaneries: { name: string } | null } | null }>()
  for (const a of asg) if (!main.has(a.clergy_id)) main.set(a.clergy_id, { role: a.role, parish: a.parishes as never })
  return clergy.map((c) => {
    const m = main.get(c.id)
    return {
      clergy_id: c.id,
      full_name: [c.title_before, c.first_name, c.last_name].filter(Boolean).join(' ') + (c.title_after ? `, ${c.title_after}` : ''),
      last_name: c.last_name,
      salutation: c.salutation ?? '',
      role_text: m?.role ?? null,
      parish_text: m?.parish?.name ?? null,
      deanery_text: m?.parish?.deaneries?.name ?? null,
      email: (c.work_email ?? '').toLowerCase(),
      diocesan: !c.religious_order_id,
    }
  })
}

const recipientRow = (r: Register, form_id: string, variant: string) => ({
  form_id, variant, clergy_id: r.clergy_id, full_name: r.full_name, last_name: r.last_name, salutation: r.salutation, role_text: r.role_text, parish_text: r.parish_text, deanery_text: r.deanery_text,
})

/** Skupina podľa funkcie vo farnosti; iné funkcie (rektor, výpomocný duchovný…) → null. */
const variantOfRole = (role: string | null) => (/^(farár|farský administrátor)/i.test(role ?? '') ? 'farar' : /^(farský vikár|kaplán)/i.test(role ?? '') ? 'kaplan' : null)

export async function addRecipient(formId: string, input: { email: string; variant: string }): Promise<Result<{ name: string }>> {
  const { user, db, form, name } = await requireForms(formId)
  const email = String(input.email ?? '').trim().toLowerCase()
  if (!form.variants[input.variant]) return { success: false, error: 'Vyberte skupinu.' }
  const r = email ? (await loadRegister(db)).find((x) => x.email === email) : null
  if (!r) return { success: false, error: 'Aktívneho kňaza s týmto pracovným e-mailom register nepozná.' }
  const { data, error } = await db.from('clergy_form_recipients').insert(recipientRow(r, form.id, input.variant)).select('id').single()
  if (error) return { success: false, error: error.code === '23505' ? `${r.full_name} už v zozname je.` : 'Kňaza sa nepodarilo pridať.' }
  await writeFormLog(db, { form_id: form.id, recipient_id: data.id, recipient_name: r.full_name, action: 'add', user_id: user.id, user_name: name, detail: { variant: input.variant } })
  revalidatePath(PATH)
  return { success: true, name: r.full_name }
}

/**
 * Ďalší rok z najnovšieho tlačiva: texty a počty sa skopírujú, číslo listu treba zadať nové.
 * Zoznam = minuloroční kňazi, ktorí sú stále v službe, s funkciou a farnosťou podľa registra
 * (kaplán, ktorý sa stal farárom, prejde do skupiny farárov). Nových kňazov len ohlási – nie každý má povinnosť.
 */
export async function createNextForm(formId: string): Promise<Result<{ id: string }>> {
  const { user, db, forms, form, name } = await requireForms(formId)
  if (form.id !== forms[0].id || form.status === 'preview') return { success: false, error: 'Ďalší rok sa pripravuje z najnovšieho sprístupneného tlačiva.' }
  const year = form.year + 1
  const next = (t: string) => t.replaceAll(String(form.year), String(year))
  const [old, register] = await Promise.all([loadRecipients(db, form.id), loadRegister(db)])
  const byId = new Map(register.map((r) => [r.clergy_id, r]))
  const preview_users = [...new Set([user.id, ...form.preview_users])]
  const variants = Object.fromEntries(Object.entries(form.variants).map(([k, v]) => [k, { ...v, ref_no: '' }]))
  const { data: created, error } = await db
    .from('clergy_forms')
    .insert({ slug: next(form.slug), kind: 'mass_intentions', year, title: next(form.title), letter_date: todaySk(), signed_by: form.signed_by, deadline: next(form.deadline), preview_users, variants })
    .select('id')
    .single()
  if (error) return { success: false, error: error.code === '23505' ? `Rok ${year} už je pripravený.` : 'Ďalší rok sa nepodarilo pripraviť.' }

  const left: string[] = []
  const moved: string[] = []
  const rows: object[] = old.flatMap((o) => {
    if (!o.clergy_id) return []
    const r = byId.get(o.clergy_id)
    if (!r) {
      left.push(o.full_name)
      return []
    }
    const byRole = variantOfRole(r.role_text)
    const variant = byRole && variants[byRole] ? byRole : o.variant
    if (variant !== o.variant) moved.push(r.full_name)
    return [recipientRow(r, created.id, variant)]
  })
  const listed = new Set(old.map((o) => o.clergy_id))
  const missing = register.filter((r) => r.diocesan && variantOfRole(r.role_text) && !listed.has(r.clergy_id)).map((r) => r.full_name)
  const keys = Object.keys(variants)
  const tests = preview_users.map((test_user, i) => ({ form_id: created.id, test_user, variant: keys[i % keys.length], full_name: 'Skúšobný príjemca', last_name: 'Skúšobný', salutation: 'Vdp.', role_text: 'skúška', parish_text: 'Moja farnosť' }))
  const results = [rows.length ? await db.from('clergy_form_recipients').insert(rows) : null, await db.from('clergy_form_recipients').insert(tests)]
  if (results.some((x) => x?.error)) {
    // bez zoznamu by ostal polovičný rok, ktorý sa nedá pripraviť znova
    await db.from('clergy_forms').delete().eq('id', created.id)
    return { success: false, error: 'Zoznam kňazov sa nepodarilo preniesť. Skúste to znova.' }
  }
  await writeFormLog(db, { form_id: created.id, action: 'create', user_id: user.id, user_name: name, detail: { from: form.slug, left, moved, missing } })
  revalidatePath(PATH)
  return { success: true, id: created.id }
}

export async function removeRecipient(formId: string, recipientId: string): Promise<Result> {
  const { user, db, form, name } = await requireForms(formId)
  const { data } = await db.from('clergy_form_recipients').delete().eq('id', recipientId).eq('form_id', form.id).is('confirmed_at', null).is('test_user', null).select('full_name').maybeSingle()
  if (!data) return { success: false, error: 'Odstrániť sa dá len kňaz, ktorý ešte nepotvrdil.' }
  await writeFormLog(db, { form_id: form.id, recipient_name: data.full_name, action: 'remove', user_id: user.id, user_name: name })
  revalidatePath(PATH)
  return { success: true }
}

export interface FormSettings {
  deadline: string
  closed: boolean
  askFulfilment: boolean
  title: string
  letterDate: string
  signedBy: string
  variants: Record<string, { ref_no: string; count: string; letter: string; pledge: string }>
}

const isDate = (d: unknown) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d))

/** List (číslo, dátum, počty, texty) sa dá meniť len v náhľade – potom by kňazi potvrdzovali rôzne znenia. */
export async function saveForm(formId: string, input: FormSettings): Promise<Result> {
  const { user, db, form, name } = await requireForms(formId)
  if (!isDate(input.deadline)) return { success: false, error: 'Zadajte termín.' }
  const preview = form.status === 'preview'
  const letter: Partial<ClergyForm> = {}
  if (preview) {
    const title = String(input.title ?? '').trim()
    const signed_by = String(input.signedBy ?? '').trim()
    if (!title || !signed_by || !isDate(input.letterDate)) return { success: false, error: 'Vyplňte názov, dátum listu a podpis.' }
    const variants = structuredClone(form.variants)
    for (const [key, v] of Object.entries(variants)) {
      const t = input.variants?.[key]
      const count = Number(t?.count)
      if (!Number.isInteger(count) || count < 1 || count > 366) return { success: false, error: `${v.label}: zadajte počet svätých omší.` }
      if (!t.letter?.trim() || !t.pledge?.trim()) return { success: false, error: 'List ani znenie potvrdenia nemôžu byť prázdne.' }
      Object.assign(v, { count, ref_no: String(t.ref_no ?? '').trim(), letter: t.letter.trim(), pledge: t.pledge.trim() })
    }
    Object.assign(letter, { title, signed_by, letter_date: input.letterDate, variants })
  }
  const status = preview ? 'preview' : input.closed ? 'closed' : 'open'
  const { data, error } = await db.from('clergy_forms').update({ deadline: input.deadline, status, ask_fulfilment: !!input.askFulfilment, ...letter }).eq('id', form.id).eq('status', form.status).select('id').maybeSingle()
  if (error || !data) return { success: false, error: 'Nastavenie sa nepodarilo uložiť. Obnovte stránku.' }
  await writeFormLog(db, { form_id: form.id, action: 'settings', user_id: user.id, user_name: name, detail: { deadline: input.deadline, status, ask_fulfilment: !!input.askFulfilment } })
  revalidatePath(PATH)
  return { success: true }
}

/** Sprístupní list kňazom a zmaže skúšobných príjemcov. E-maily sa neposielajú – na to je samostatné tlačidlo. */
export async function openForm(formId: string): Promise<Result> {
  const { user, db, form, name } = await requireForms(formId)
  if (Object.values(form.variants).some((v) => !v.ref_no)) return { success: false, error: 'Najprv doplňte číslo listu (Prot. č.) pre každú skupinu.' }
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
