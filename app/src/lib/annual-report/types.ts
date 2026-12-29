import type { Answers, AnswerValue } from './questions'

export type ReportStatus = 'draft' | 'submitted' | 'returned' | 'verified'
export type RoundStatus = 'preview' | 'open' | 'closed'

export interface Round {
  year: number
  deadline: string
  status: RoundStatus
  preview_users: string[]
  /** kam chodia upozornenia pre úrad (082) */
  notify_emails: string[]
}

export interface Report {
  id: string
  year: number
  parish_id: string
  status: ReportStatus
  answers: Answers
  /** naposledy odoslaná verzia – porovnanie pri oprave (082) */
  submitted_answers: Answers | null
  submitted_by: string | null
  original: Record<string, string> | null
  source: 'web' | 'import'
  version: number
  submitted_at: string | null
  submitted_name: string | null
  verified_at: string | null
  verified_name: string | null
  review_note: string | null
  unlock_requested_at: string | null
  unlock_reason: string | null
  updated_at: string
}

export interface ReportLogEntry {
  id: string
  user_name: string | null
  action: string
  note: string | null
  changes: Record<string, [AnswerValue, AnswerValue]> | null
  created_at: string
}

export const STATUS_TEXT: Record<ReportStatus | 'missing', string> = {
  missing: 'Nevyplnený',
  draft: 'Rozpracovaný',
  submitted: 'Odoslaný – čaká na overenie',
  returned: 'Vrátený na opravu',
  verified: 'Prijatý',
}

export const LOG_TEXT: Record<string, string> = {
  submit: 'Odoslanie výkazu',
  resubmit: 'Odoslanie opravy',
  verify: 'Overenie a prijatie',
  return: 'Vrátenie na opravu',
  unlock_request: 'Žiadosť o odomknutie',
  unlock: 'Odomknutie',
  unlock_reject: 'Zamietnutie žiadosti o odomknutie',
  admin_update: 'Úprava biskupským úradom',
  import: 'Import z Google formulára',
}

const ZONE = 'Europe/Bratislava'
export const formatDateTime = (iso: string) =>
  new Date(iso).toLocaleString('sk-SK', { timeZone: ZONE, day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' })
export const formatDay = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString('sk-SK', { timeZone: ZONE, day: 'numeric', month: 'long', year: 'numeric' })
/** Dnešný dátum na Slovensku (YYYY-MM-DD). */
export const todaySk = () => new Date().toLocaleDateString('sv-SE', { timeZone: ZONE })

export const reviewHref = (parishId: string, year: number) => `/admin/rocny-vykaz/${parishId}/${year}`
export const reportHref = (parishId: string, year: number) => `/knazska-zona/vykaz/${parishId}/${year}`
