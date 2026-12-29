import { after } from 'next/server'
import { headers } from 'next/headers'
import type { SupabaseClient } from '@supabase/supabase-js'
import { escapeHtml, type EmailVariables } from '@/lib/email/render'
import { sendTemplateEmail } from '@/lib/email/send'
import { siteBaseUrl } from '@/lib/site-server'
import { QUESTION_BY_ID, SECTIONS, answerText, isEmpty, type AnswerValue, type Answers } from './questions'
import { formatDateTime, reportHref, reviewHref, type Report, type Round } from './types'
import type { MyReportItem } from './server'

/**
 * E-maily k ročnému výkazu (082). Posielajú sa až po odpovedi servera (after) a ich zlyhanie
 * akciu nepokazí – výsledok je v histórii e-mailov (email_logs).
 */

type Changes = Record<string, [AnswerValue, AnswerValue]>

function send(templateKey: string, to: (string | null | undefined)[], variables: EmailVariables) {
  const emails = [...new Set(to.flatMap((e) => (e ? [e.toLowerCase()] : [])))]
  after(async () => {
    for (const email of emails) await sendTemplateEmail({ templateKey, to: email, variables })
  })
}

/** V náhľade vedú odkazy na web, kde sa práve skúša (test.mojkrok.sk), inak vždy na dcza.sk. */
async function baseUrl(round: Round): Promise<string> {
  if (round.status !== 'preview') return siteBaseUrl('dcza')
  const h = await headers()
  const host = h.get('host')
  return host ? `${h.get('x-forwarded-proto') ?? 'https'}://${host}` : siteBaseUrl('dcza')
}

async function common(round: Round, parish: { id: string; name: string }): Promise<EmailVariables> {
  const base = await baseUrl(round)
  return { year: String(round.year), parish_name: parish.name, form_url: base + reportHref(parish.id, round.year), review_url: base + reviewHref(parish.id, round.year) }
}

const sent = (r: Report): EmailVariables => ({ submitted_at: r.submitted_at ? formatDateTime(r.submitted_at) : '', submitted_by: r.submitted_name ?? '' })

function answersHtml(a: Answers): string {
  const cell = 'padding:4px 0;border-bottom:1px solid #e2effb;vertical-align:top;'
  const rows = SECTIONS.map((s) => {
    const questions = s.questions.filter((q) => !q.optional || !isEmpty(a[q.id]))
    if (!questions.length) return ''
    return (
      `<tr><td colspan="2" style="padding:14px 0 4px;font-weight:bold;color:#095096;">${escapeHtml(s.title)}</td></tr>` +
      questions.map((q) => `<tr><td style="${cell}">${escapeHtml(q.label)}</td><td style="${cell}padding-left:16px;text-align:right;font-weight:bold;">${escapeHtml(answerText(q, a[q.id]))}</td></tr>`).join('')
    )
  })
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:14px;">${rows.join('')}</table>`
}

function changesHtml(changes: Changes): string {
  const items = Object.entries(changes).flatMap(([id, [from, to]]) => {
    const q = QUESTION_BY_ID.get(id)
    return q ? [`<li>${escapeHtml(q.label)}: ${escapeHtml(answerText(q, from))} → <strong>${escapeHtml(answerText(q, to))}</strong></li>`] : []
  })
  return `<ul>${items.join('')}</ul>`
}

/** Prvé odoslanie: farárovi potvrdenie s odpoveďami, úradu upozornenie. */
export async function notifySubmitted(item: MyReportItem, saved: Report, userEmail: string | undefined) {
  const vars = { ...(await common(item.round, item.parish)), ...sent(saved) }
  send('annual_report_submitted', [userEmail], { ...vars, answers_html: answersHtml(saved.answers), corrected: false })
  send('annual_report_office_submitted', item.round.notify_emails, vars)
}

/** Odoslaná oprava: úrad dostane zoznam zmien (changes = null → predchádzajúca verzia nie je známa). */
export async function notifyCorrected(item: MyReportItem, saved: Report, userEmail: string | undefined, changes: Changes | null) {
  const vars = { ...(await common(item.round, item.parish)), ...sent(saved) }
  send('annual_report_submitted', [userEmail], { ...vars, answers_html: answersHtml(saved.answers), corrected: true })
  send('annual_report_office_corrected', item.round.notify_emails, { ...vars, has_changes: !!changes && Object.keys(changes).length > 0, unchanged: !!changes && !Object.keys(changes).length, changes_html: changes ? changesHtml(changes) : '' })
}

export async function notifyUnlockRequest(item: MyReportItem, name: string, reason: string) {
  send('annual_report_office_unlock_request', item.round.notify_emails, { ...(await common(item.round, item.parish)), submitted_by: name, note: reason })
}

/**
 * Rozhodnutie úradu správcovi farnosti. Berie sa aktuálny správca (po preložení nový farár);
 * pri skúšobnej farnosti ten, kto výkaz odoslal, aby si celý postup mohli skúsiť obaja administrátori.
 */
export async function notifyParish(db: SupabaseClient, round: Round, report: Report, templateKey: string, note = '') {
  const [{ data: parish }, { data: admin }] = await Promise.all([
    db.from('parishes').select('id, name, official_name, is_demo').eq('id', report.parish_id).maybeSingle(),
    db.from('parish_users').select('user_id').eq('parish_id', report.parish_id).eq('role', 'admin').limit(1).maybeSingle(),
  ])
  if (!parish) return
  const userId = (parish.is_demo && report.submitted_by) || (admin?.user_id as string | undefined)
  if (!userId) return console.error(`[rocny-vykaz] ${templateKey}: ${parish.name} nemá správcu, e-mail neodišiel`)
  const { data } = await db.auth.admin.getUserById(userId)
  send(templateKey, [data?.user?.email], { ...(await common(round, { id: parish.id, name: parish.official_name || parish.name })), note })
}
