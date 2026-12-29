'use server'

import { revalidatePath } from 'next/cache'
import * as ExcelJS from 'exceljs'
import { ForbiddenError, getSessionUser, getUserAccess, requirePermission } from '@/lib/auth'
import { serviceDb } from '@/lib/parishes/access'
import { sendTemplateEmail } from '@/lib/email/send'
import { siteBaseUrl } from '@/lib/site-server'
import { QUESTIONS, REPORT_TITLE, answerText, diffAnswers, missingQuestions, sanitizeAnswers, type Answers } from '@/lib/annual-report/questions'
import { STATUS_TEXT, formatDateTime, formatDay, reportHref, type Report, type ReportLogEntry, type ReportStatus, type Round } from '@/lib/annual-report/types'
import { notifyParish } from '@/lib/annual-report/notify'
import { getPreviousReport, getReport, getReportById, getReportLog, listVisibleRounds, reportUserName, writeReport, writeReportLog } from '@/lib/annual-report/server'

/** Ročný výkaz farností – kontrola, overenie, odomknutie a export (biskupský úrad). */

const PERM = 'manage_annual_reports'
const CONFLICT = 'Výkaz sa medzitým zmenil. Obnovte stránku a skontrolujte ho znova.'

type Result<T = object> = ({ success: true } & T) | { success: false; error: string }

/** Oprávnenie + ročníky viditeľné používateľovi (náhľad len pre preview_users). */
async function requireReports(year?: number) {
  const { user } = await requirePermission(PERM)
  const db = serviceDb()
  const rounds = await listVisibleRounds(db, user.id)
  const round = year == null ? null : (rounds.find((r) => r.year === year) ?? null)
  if (!rounds.length || (year != null && !round)) throw new ForbiddenError()
  return { user, db, rounds, round: round as Round }
}

/** Upozornenie v menu administrácie: koľko výkazov čaká na úrad. */
export async function getReportNotice(): Promise<{ visible: boolean; waiting: number }> {
  const none = { visible: false, waiting: 0 }
  const user = await getSessionUser()
  if (!user) return none
  const access = await getUserAccess(user.id)
  if (!access.isAdmin && !access.permissions.includes(PERM)) return none
  const db = serviceDb()
  const rounds = await listVisibleRounds(db, user.id)
  if (!rounds.length) return none
  const { count } = await db
    .from('annual_reports')
    .select('id', { count: 'exact', head: true })
    .in('year', rounds.map((r) => r.year))
    .or('status.eq.submitted,and(status.eq.verified,unlock_requested_at.not.is.null)')
  return { visible: true, waiting: count ?? 0 }
}

export interface ReportRow {
  parish_id: string
  name: string
  deanery: string | null
  demo: boolean
  status: ReportStatus | 'missing'
  submitted_at: string | null
  submitted_name: string | null
  unlock_requested: boolean
}

export interface TotalRow {
  id: string
  label: string
  now: number
  /** tie isté farnosti minulý rok */
  prevSame: number
  prevAll: number
}

export interface ReportsOverview {
  round: Round
  years: number[]
  rows: ReportRow[]
  totals: TotalRow[]
  hasPrevious: boolean
}

/** Do súčtov a exportu idú len odovzdané výkazy. */
const isDelivered = (r: { status: string } | undefined | null) => r?.status === 'submitted' || r?.status === 'verified'

type Db = ReturnType<typeof serviceDb>

async function loadYear(db: Db, year: number, withDemo: boolean) {
  const [parishes, deaneries, reports] = await Promise.all([
    db.from('parishes').select('id, name, official_name, deanery_id, is_demo').eq('kind', 'parish').eq('is_active', true),
    db.from('deaneries').select('id, name'),
    db.from('annual_reports').select('id, parish_id, status, answers, submitted_at, submitted_name, unlock_requested_at').eq('year', year),
  ])
  const failed = parishes.error ?? deaneries.error ?? reports.error
  if (failed) throw new Error(failed.message)
  const deanery = new Map((deaneries.data ?? []).map((d) => [d.id as string, d.name as string]))
  const byParish = new Map((reports.data ?? []).map((r) => [r.parish_id as string, r as unknown as Report]))
  const list = (parishes.data ?? [])
    .filter((p) => withDemo || !p.is_demo)
    .map((p) => ({ id: p.id as string, name: (p.official_name || p.name) as string, deanery: p.deanery_id ? (deanery.get(p.deanery_id) ?? null) : null, demo: !!p.is_demo }))
    .sort((a, b) => Number(b.demo) - Number(a.demo) || a.name.localeCompare(b.name, 'sk'))
  return { list, byParish }
}

const numberOf = (a: Answers | undefined, id: string) => (a?.[id] === 'yes' ? 1 : typeof a?.[id] === 'number' ? (a[id] as number) : 0)

export async function getReportsOverview(requested?: number): Promise<ReportsOverview> {
  const { db, rounds } = await requireReports()
  const round = rounds.find((r) => r.year === requested) ?? rounds[0]
  const [{ list, byParish }, prev] = await Promise.all([loadYear(db, round.year, round.status === 'preview'), loadYear(db, round.year - 1, false)])
  const delivered = list.filter((p) => !p.demo && isDelivered(byParish.get(p.id)))
  const prevDelivered = prev.list.filter((p) => isDelivered(prev.byParish.get(p.id)))
  const deliveredIds = new Set(delivered.map((p) => p.id))
  return {
    round,
    years: rounds.map((r) => r.year),
    rows: list.map((p) => {
      const r = byParish.get(p.id)
      return {
        parish_id: p.id,
        name: p.name,
        deanery: p.deanery,
        demo: p.demo,
        status: r?.status ?? 'missing',
        submitted_at: r?.submitted_at ?? null,
        submitted_name: r?.submitted_name ?? null,
        unlock_requested: !!r?.unlock_requested_at,
      }
    }),
    totals: QUESTIONS.filter((q) => q.type === 'number' || q.type === 'yesno').map((q) => ({
      id: q.id,
      label: q.type === 'yesno' ? `${q.label} (počet farností „áno“)` : q.label,
      now: delivered.reduce((s, p) => s + numberOf(byParish.get(p.id)?.answers, q.id), 0),
      prevSame: prevDelivered.reduce((s, p) => s + (deliveredIds.has(p.id) ? numberOf(prev.byParish.get(p.id)?.answers, q.id) : 0), 0),
      prevAll: prevDelivered.reduce((s, p) => s + numberOf(prev.byParish.get(p.id)?.answers, q.id), 0),
    })),
    hasPrevious: prevDelivered.length > 0,
  }
}

export interface ReportDetail {
  round: Round
  parish: { id: string; name: string }
  report: Report | null
  previous: Report | null
  log: ReportLogEntry[]
}

export async function getReportDetail(parishId: string, year: number): Promise<ReportDetail | null> {
  const { db, round } = await requireReports(year)
  const { data: p } = await db.from('parishes').select('id, name, official_name').eq('id', parishId).eq('kind', 'parish').maybeSingle()
  if (!p) return null
  const [report, previous] = await Promise.all([getReport(db, p.id, year), getPreviousReport(db, p.id, year)])
  return { round, parish: { id: p.id, name: p.official_name || p.name }, report, previous, log: report ? await getReportLog(db, report.id) : [] }
}

function refresh() {
  revalidatePath('/admin/rocny-vykaz', 'layout')
  revalidatePath('/knazska-zona', 'layout')
}

/** Načíta výkaz na posúdenie; verzia = to, čo mal úrad na obrazovke (farár mohol medzitým poslať opravu). */
async function forReview(reportId: string, version: number) {
  const { user, db, rounds } = await requireReports()
  const report = await getReportById(db, reportId)
  if (!report || !rounds.some((r) => r.year === report.year)) throw new ForbiddenError()
  const round = rounds.find((r) => r.year === report.year)!
  return { user, db, report, round, fresh: report.version === version, name: await reportUserName(db, user) }
}

/** Overiť a prijať → výkaz sa farárovi zamkne. */
export async function verifyReport(reportId: string, version: number): Promise<Result> {
  const { user, db, report, round, fresh, name } = await forReview(reportId, version)
  if (!fresh) return { success: false, error: CONFLICT }
  if (report.status !== 'submitted') return { success: false, error: 'Prijať sa dá len odoslaný výkaz.' }
  const saved = await writeReport(db, { parishId: report.parish_id, year: report.year }, report, {
    status: 'verified', verified_at: new Date().toISOString(), verified_by: user.id, verified_name: name, review_note: null, unlock_requested_at: null, unlock_reason: null,
  })
  if (!saved) return { success: false, error: CONFLICT }
  await writeReportLog(db, report.id, user.id, name, 'verify')
  await notifyParish(db, round, report, 'annual_report_verified')
  refresh()
  return { success: true }
}

/** Vrátiť na opravu (odoslaný výkaz) alebo odomknúť (prijatý výkaz, aj na žiadosť farára). */
export async function returnReport(reportId: string, version: number, noteInput: string): Promise<Result> {
  const { user, db, report, round, fresh, name } = await forReview(reportId, version)
  if (!fresh) return { success: false, error: CONFLICT }
  const unlock = report.status === 'verified'
  if (!unlock && report.status !== 'submitted') return { success: false, error: 'Vrátiť sa dá len odoslaný alebo prijatý výkaz.' }
  const note = String(noteInput ?? '').trim().slice(0, 1000) || (report.unlock_requested_at ? 'Výkaz sme odomkli na Vašu žiadosť. Opravte ho, prosím, a znova odošlite.' : '')
  if (!note) return { success: false, error: 'Napíšte farárovi, čo treba opraviť.' }
  const saved = await writeReport(db, { parishId: report.parish_id, year: report.year }, report, {
    status: 'returned', review_note: note, verified_at: null, verified_by: null, verified_name: null, unlock_requested_at: null, unlock_reason: null,
  })
  if (!saved) return { success: false, error: CONFLICT }
  await writeReportLog(db, report.id, user.id, name, unlock ? 'unlock' : 'return', { note })
  await notifyParish(db, round, report, unlock ? 'annual_report_unlocked' : 'annual_report_returned', note)
  refresh()
  return { success: true }
}

/** Zamietnuť žiadosť o odomknutie – výkaz ostáva prijatý; dôvod farár vidí v histórii. */
export async function rejectUnlock(reportId: string, version: number, noteInput: string): Promise<Result> {
  const { user, db, report, round, fresh, name } = await forReview(reportId, version)
  if (!fresh) return { success: false, error: CONFLICT }
  if (report.status !== 'verified' || !report.unlock_requested_at) return { success: false, error: 'Žiadosť o odomknutie už neexistuje.' }
  const note = String(noteInput ?? '').trim().slice(0, 1000)
  if (!note) return { success: false, error: 'Napíšte dôvod zamietnutia.' }
  const saved = await writeReport(db, { parishId: report.parish_id, year: report.year }, report, { unlock_requested_at: null, unlock_reason: null })
  if (!saved) return { success: false, error: CONFLICT }
  await writeReportLog(db, report.id, user.id, name, 'unlock_reject', { note })
  await notifyParish(db, round, report, 'annual_report_unlock_rejected', note)
  refresh()
  return { success: true }
}

/** Oprava údajov úradom, alebo vyplnenie za farnosť (výkaz odovzdaný na papieri, farnosť bez správcu). */
export async function adminSaveReport(parishId: string, year: number, version: number | null, input: unknown): Promise<Result> {
  const { user, db } = await requireReports(year)
  const { data: p } = await db.from('parishes').select('id').eq('id', parishId).eq('kind', 'parish').maybeSingle()
  if (!p) return { success: false, error: 'Farnosť sa nenašla.' }
  const report = await getReport(db, parishId, year)
  if ((report?.version ?? null) !== version) return { success: false, error: CONFLICT }
  const answers = sanitizeAnswers(input)
  const missing = missingQuestions(answers)
  if (missing.length) return { success: false, error: `Chýba odpoveď: ${missing.slice(0, 3).map((q) => q.label).join('; ')}${missing.length > 3 ? ` a ďalšie (${missing.length - 3})` : ''}.` }
  const name = await reportUserName(db, user)
  const delivered = isDelivered(report)
  const saved = await writeReport(db, { parishId, year }, report, {
    answers,
    submitted_answers: answers,
    ...(delivered ? {} : { status: 'submitted', submitted_at: new Date().toISOString(), submitted_by: user.id, submitted_name: `${name} (biskupský úrad)`, review_note: null }),
  })
  if (!saved) return { success: false, error: CONFLICT }
  await writeReportLog(db, saved.id, user.id, name, 'admin_update', { changes: diffAnswers(report?.answers ?? {}, answers) })
  refresh()
  return { success: true }
}

// ------------------------------------------------------------------ ročníky

/** Sprístupniť ročník farnostiam. Skúšobné výkazy z náhľadu sa zmažú; importované ostávajú. */
export async function openRound(year: number): Promise<Result> {
  const { db, round, rounds } = await requireReports(year)
  if (round.status !== 'preview') return { success: false, error: 'Ročník už nie je v náhľade.' }
  // staršie ročníky sa sprístupnia (len na čítanie) spolu s najnovším
  if (round.year !== rounds[0].year) return { success: false, error: `Sprístupnite najnovší ročník ${rounds[0].year}.` }
  const now = new Date().toISOString()
  // stavový prechod má prednosť – ďalšie volanie už skúšobné výkazy nemaže
  const { data: opened, error } = await db.from('annual_report_rounds').update({ status: 'open', opened_at: now }).eq('year', year).eq('status', 'preview').select('year').maybeSingle()
  if (error || !opened) return { success: false, error: 'Ročník sa nepodarilo otvoriť.' }
  const { error: delError } = await db.from('annual_reports').delete().eq('year', year).neq('source', 'import').lte('created_at', now)
  // staršie ročníky z náhľadu (import) farnosti uvidia len na čítanie
  const older = rounds.filter((r) => r.year < year && r.status === 'preview').map((r) => r.year)
  if (older.length) {
    await db.from('annual_reports').delete().in('year', older).neq('source', 'import')
    await db.from('annual_report_rounds').update({ status: 'closed', opened_at: now }).in('year', older).eq('status', 'preview')
  }
  refresh()
  return delError ? { success: false, error: 'Ročník je otvorený, ale skúšobné výkazy sa nepodarilo zmazať.' } : { success: true }
}

export async function updateRound(year: number, input: { deadline: string; closed: boolean; notifyEmails: string }): Promise<Result> {
  const { db, round } = await requireReports(year)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.deadline) || Number.isNaN(Date.parse(input.deadline))) return { success: false, error: 'Neplatný termín.' }
  const notify_emails = [...new Set(String(input.notifyEmails ?? '').toLowerCase().split(/[\s,;]+/).filter(Boolean))]
  const invalid = notify_emails.find((e) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))
  if (invalid) return { success: false, error: `Neplatný e-mail: ${invalid}` }
  const status = round.status === 'preview' ? 'preview' : input.closed ? 'closed' : 'open'
  const { error } = await db.from('annual_report_rounds').update({ deadline: input.deadline, status, notify_emails }).eq('year', year).eq('status', round.status)
  if (error) return { success: false, error: 'Uloženie zlyhalo.' }
  refresh()
  return { success: true }
}

/** Nový ročník začína v náhľade u toho, kto ho založil. */
export async function createNextRound(): Promise<Result<{ year: number }>> {
  const { user, db, rounds } = await requireReports()
  const latest = rounds[0]
  const year = latest.year + 1
  if (year > new Date().getFullYear()) return { success: false, error: `Ročník ${year} sa dá založiť až v roku ${year}.` }
  const preview_users = [...new Set([user.id, ...latest.preview_users])]
  const { error } = await db.from('annual_report_rounds').insert({ year, deadline: `${year + 1}-01-15`, status: 'preview', preview_users, notify_emails: latest.notify_emails })
  if (error) return { success: false, error: 'Ročník sa nepodarilo založiť.' }
  refresh()
  return { success: true, year }
}

// ------------------------------------------------------------------ pripomienka a export

/** Pripomienka správcom farností, ktoré výkaz ešte neodovzdali. Len ručne a len v otvorenom ročníku. */
export async function sendReportReminders(year: number): Promise<Result<{ sent: number; failed: number; without: string[] }>> {
  const { db, round } = await requireReports(year)
  if (round.status !== 'open') return { success: false, error: 'Pripomienky sa dajú poslať až po otvorení ročníka farnostiam.' }
  const { list, byParish } = await loadYear(db, year, false)
  const waiting = list.filter((p) => !isDelivered(byParish.get(p.id)))
  if (!waiting.length) return { success: true, sent: 0, failed: 0, without: [] }
  const { data: admins } = await db.from('parish_users').select('parish_id, user_id').eq('role', 'admin').in('parish_id', waiting.map((p) => p.id))
  const userOf = new Map((admins ?? []).map((a) => [a.parish_id as string, a.user_id as string]))
  const base = siteBaseUrl('dcza')
  let sent = 0
  let failed = 0
  const without: string[] = []
  for (let i = 0; i < waiting.length; i += 5) {
    await Promise.all(
      waiting.slice(i, i + 5).map(async (p) => {
        const userId = userOf.get(p.id)
        const email = userId ? (await db.auth.admin.getUserById(userId)).data?.user?.email : null
        if (!email) return void without.push(p.name)
        const res = await sendTemplateEmail({
          templateKey: 'annual_report_reminder',
          to: email,
          variables: { year: String(year), parish_name: p.name, deadline: formatDay(round.deadline), form_url: `${base}/prihlasenie?redirect=${encodeURIComponent(reportHref(p.id, year))}` },
        })
        if (res.success) sent++
        else failed++
      }),
    )
  }
  return { success: true, sent, failed, without }
}

export async function exportReportsXlsx(year: number): Promise<Result<{ fileName: string; base64: string }>> {
  const { db } = await requireReports(year)
  const { list, byParish } = await loadYear(db, year, false)
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet(`Rok ${year}`, { views: [{ state: 'frozen', xSplit: 2, ySplit: 2 }] })
  ws.addRow([`${REPORT_TITLE} za rok ${year}`]).font = { bold: true, size: 13 }
  const FIXED = ['Farnosť', 'Dekanát', 'Stav', 'Odoslané', 'Odoslal(a)']
  const head = ws.addRow([...FIXED, ...QUESTIONS.map((q) => q.label)])
  head.font = { bold: true }
  head.alignment = { wrapText: true, vertical: 'top' }
  head.eachCell((c) => {
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2EFFB' } }
  })
  for (const p of list) {
    const r = byParish.get(p.id)
    const done = isDelivered(r)
    ws.addRow([
      p.name,
      p.deanery ?? '',
      STATUS_TEXT[r?.status ?? 'missing'],
      done && r?.submitted_at ? formatDateTime(r.submitted_at) : '',
      done ? (r?.submitted_name ?? '') : '',
      ...QUESTIONS.map((q) => {
        const v = done ? r!.answers[q.id] : undefined
        return v == null ? null : typeof v === 'number' ? v : answerText(q, v)
      }),
    ])
  }
  const last = ws.rowCount
  const sum = ws.addRow(['Spolu'])
  sum.font = { bold: true }
  QUESTIONS.forEach((q, i) => {
    const col = FIXED.length + 1 + i
    const letter = ws.getColumn(col).letter
    if (q.type === 'number') sum.getCell(col).value = { formula: `SUM(${letter}3:${letter}${last})`, result: list.reduce((s, p) => s + (isDelivered(byParish.get(p.id)) ? numberOf(byParish.get(p.id)!.answers, q.id) : 0), 0) }
    ws.getColumn(col).width = q.type === 'choice' || q.type === 'text' ? 32 : 16
    if (q.type === 'number') ws.getColumn(col).numFmt = '#,##0'
  })
  ;[38, 20, 26, 20, 28].forEach((w, i) => (ws.getColumn(i + 1).width = w))
  const buffer = await wb.xlsx.writeBuffer()
  return { success: true, fileName: `rocny-vykaz-farnosti-${year}.xlsx`, base64: Buffer.from(buffer).toString('base64') }
}
