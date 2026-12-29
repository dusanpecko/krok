'use server'

import { revalidatePath } from 'next/cache'
import { requireAuth } from '@/lib/auth'
import { serviceDb } from '@/lib/parishes/access'
import { diffAnswers, missingQuestions, sanitizeAnswers } from '@/lib/annual-report/questions'
import { notifyCorrected, notifySubmitted, notifyUnlockRequest } from '@/lib/annual-report/notify'
import { canEdit, getMyReport, reportUserName, writeReport, writeReportLog } from '@/lib/annual-report/server'

/** Ročný výkaz – akcie farára / administrátora farnosti (kňazská zóna). */

type Result<T = object> = ({ success: true } & T) | { success: false; error: string }

const NO_ACCESS = 'K výkazu tejto farnosti nemáte prístup.'
const LOCKED = 'Výkaz je zamknutý. Ak ste našli chybu, požiadajte o odomknutie.'
const CONFLICT = 'Výkaz sa medzitým zmenil (iná karta alebo biskupský úrad). Obnovte stránku.'

async function load(parishId: string, year: number) {
  const user = await requireAuth()
  const db = serviceDb()
  return { user, db, item: await getMyReport(user, String(parishId), Number(year), db) }
}

/** Priebežné ukladanie rozpracovaného alebo vráteného výkazu. Odoslaný sa mení len novým odoslaním. */
export async function saveReportDraft(parishId: string, year: number, input: unknown): Promise<Result<{ savedAt: string }>> {
  const { db, item } = await load(parishId, year)
  if (!item) return { success: false, error: NO_ACCESS }
  const { report, round } = item
  if (!canEdit(round, report)) return { success: false, error: LOCKED }
  if (report?.status === 'submitted') return { success: false, error: 'Výkaz je už odoslaný. Obnovte stránku.' }
  const saved = await writeReport(db, { parishId, year }, report, { answers: sanitizeAnswers(input) })
  return saved ? { success: true, savedAt: saved.updated_at } : { success: false, error: CONFLICT }
}

/** Odoslanie úradu; opätovné odoslanie je možné, kým úrad výkaz neprijme. */
export async function submitReport(parishId: string, year: number, input: unknown): Promise<Result> {
  const { user, db, item } = await load(parishId, year)
  if (!item) return { success: false, error: NO_ACCESS }
  const { report, round } = item
  if (!canEdit(round, report)) return { success: false, error: LOCKED }
  const answers = sanitizeAnswers(input)
  const missing = missingQuestions(answers)
  if (missing.length) return { success: false, error: `Chýba odpoveď: ${missing.slice(0, 3).map((q) => q.label).join('; ')}${missing.length > 3 ? ` a ďalšie (${missing.length - 3})` : ''}.` }

  const name = await reportUserName(db, user)
  const saved = await writeReport(db, { parishId, year }, report, {
    answers,
    submitted_answers: answers,
    status: 'submitted',
    submitted_at: new Date().toISOString(),
    submitted_by: user.id,
    submitted_name: name,
    review_note: null,
  })
  if (!saved) return { success: false, error: CONFLICT }
  const again = !!report?.submitted_at
  const before = report?.submitted_answers ?? (report?.status === 'submitted' ? report.answers : null)
  const changes = again && before ? diffAnswers(before, answers) : null
  await writeReportLog(db, saved.id, user.id, name, again ? 'resubmit' : 'submit', { changes })
  await (again ? notifyCorrected(item, saved, user.email, changes) : notifySubmitted(item, saved, user.email))
  revalidatePath('/knazska-zona', 'layout')
  return { success: true }
}

/** Prijatý výkaz je zamknutý – farár požiada o odomknutie s dôvodom. */
export async function requestReportUnlock(parishId: string, year: number, reason: string): Promise<Result> {
  const { user, db, item } = await load(parishId, year)
  if (!item?.report) return { success: false, error: NO_ACCESS }
  const text = String(reason ?? '').trim().slice(0, 1000)
  if (!text) return { success: false, error: 'Napíšte, čo treba opraviť.' }
  if (item.report.status !== 'verified') return { success: false, error: 'Výkaz nie je zamknutý. Obnovte stránku.' }
  if (item.report.unlock_requested_at) return { success: false, error: 'Žiadosť už bola odoslaná.' }
  const saved = await writeReport(db, { parishId, year }, item.report, { unlock_requested_at: new Date().toISOString(), unlock_reason: text })
  if (!saved) return { success: false, error: CONFLICT }
  const name = await reportUserName(db, user)
  await writeReportLog(db, saved.id, user.id, name, 'unlock_request', { note: text })
  await notifyUnlockRequest(item, name, text)
  revalidatePath('/knazska-zona', 'layout')
  return { success: true }
}
