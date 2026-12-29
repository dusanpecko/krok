import type { SupabaseClient, User } from '@supabase/supabase-js'
import { serviceDb } from '@/lib/parishes/access'
import type { Report, ReportLogEntry, Round } from './types'

/**
 * Ročný výkaz farnosti (081) – serverová časť spoločná pre kňazskú zónu a administráciu.
 * Ročník v náhľade (preview) vidia len používatelia z preview_users a vypĺňajú ho za skúšobnú
 * farnosť (is_demo); po otvorení ho vypĺňa správca farnosti (parish_users.role = 'admin').
 */

export interface ReportParish {
  id: string
  name: string
}

const REPORT_COLS =
  'id, year, parish_id, status, answers, submitted_answers, submitted_by, original, source, version, submitted_at, submitted_name, verified_at, verified_name, review_note, unlock_requested_at, unlock_reason, updated_at'

export const roundVisible = (r: Round, userId: string) => r.status !== 'preview' || r.preview_users.includes(userId)

/** Ročníky, ktoré používateľ smie vidieť, od najnovšieho. Bez migrácie 081 → prázdny zoznam. */
export async function listVisibleRounds(db: SupabaseClient, userId: string): Promise<Round[]> {
  const { data } = await db.from('annual_report_rounds').select('year, deadline, status, preview_users, notify_emails').order('year', { ascending: false })
  return ((data ?? []) as Round[]).filter((r) => roundVisible(r, userId))
}

type ParishRow = { id: string; name: string; official_name: string | null; kind: string; is_active: boolean; is_demo: boolean }
const toParish = (p: ParishRow): ReportParish => ({ id: p.id, name: p.official_name || p.name })

/** Skutočné farnosti, ktorých je používateľ správcom (farár / administrátor). */
async function adminParishes(db: SupabaseClient, userId: string): Promise<ReportParish[]> {
  const { data } = await db.from('parish_users').select('parishes(id, name, official_name, kind, is_active, is_demo)').eq('user_id', userId).eq('role', 'admin')
  return ((data ?? []) as unknown as { parishes: ParishRow | null }[])
    .flatMap((r) => (r.parishes && r.parishes.kind === 'parish' && r.parishes.is_active && !r.parishes.is_demo ? [toParish(r.parishes)] : []))
    .sort((a, b) => a.name.localeCompare(b.name, 'sk'))
}

export async function demoParishes(db: SupabaseClient): Promise<ReportParish[]> {
  const { data } = await db.from('parishes').select('id, name, official_name, kind, is_active, is_demo').eq('is_demo', true)
  return ((data ?? []) as ParishRow[]).map(toParish)
}

export interface MyReportItem {
  round: Round
  parish: ReportParish
  report: Report | null
}

/** Výkazy používateľa vo všetkých ročníkoch (najnovší prvý); chýbajúci výkaz má report = null. */
export async function listMyReports(user: User, db = serviceDb()): Promise<MyReportItem[]> {
  const rounds = await listVisibleRounds(db, user.id)
  if (!rounds.length) return []
  const preview = rounds.some((r) => r.status === 'preview')
  const [mine, demo] = await Promise.all([adminParishes(db, user.id), preview ? demoParishes(db) : Promise.resolve([])])
  const pairs = rounds.flatMap((round) => (round.status === 'preview' ? demo : mine).map((parish) => ({ round, parish })))
  if (!pairs.length) return []
  const { data } = await db
    .from('annual_reports')
    .select(REPORT_COLS)
    .in('parish_id', [...new Set(pairs.map((p) => p.parish.id))])
    .in('year', [...new Set(pairs.map((p) => p.round.year))])
  const byKey = new Map(((data ?? []) as Report[]).map((r) => [`${r.year}:${r.parish_id}`, r]))
  return pairs.map((p) => ({ ...p, report: byKey.get(`${p.round.year}:${p.parish.id}`) ?? null }))
}

/** Výkaz čaká na farára: nový alebo rozpracovaný v otvorenom ročníku, alebo vrátený na opravu. */
export const needsAttention = (i: MyReportItem) => (i.report?.status === 'returned' ? true : i.round.status !== 'closed' && (!i.report || i.report.status === 'draft'))

/** Smie farár výkaz meniť? Vrátený aj po uzavretí ročníka; prijatý nikdy. */
export function canEdit(round: Round, report: Report | null): boolean {
  if (report?.status === 'returned') return true
  return round.status !== 'closed' && report?.status !== 'verified'
}

/** Výkaz farnosti pre prihláseného správcu; null = nemá k nemu prístup. */
export async function getMyReport(user: User, parishId: string, year: number, db = serviceDb()): Promise<MyReportItem | null> {
  const items = await listMyReports(user, db)
  return items.find((i) => i.parish.id === parishId && i.round.year === year) ?? null
}

export async function getReport(db: SupabaseClient, parishId: string, year: number): Promise<Report | null> {
  const { data } = await db.from('annual_reports').select(REPORT_COLS).eq('parish_id', parishId).eq('year', year).maybeSingle()
  return (data as Report | null) ?? null
}

export async function getReportById(db: SupabaseClient, id: string): Promise<Report | null> {
  const { data } = await db.from('annual_reports').select(REPORT_COLS).eq('id', id).maybeSingle()
  return (data as Report | null) ?? null
}

/** Odovzdaný výkaz za predchádzajúci rok – porovnanie a predvyplnenie. */
export async function getPreviousReport(db: SupabaseClient, parishId: string, year: number): Promise<Report | null> {
  const prev = await getReport(db, parishId, year - 1)
  return prev && (prev.status === 'verified' || prev.status === 'submitted') ? prev : null
}

export async function getReportLog(db: SupabaseClient, reportId: string): Promise<ReportLogEntry[]> {
  const { data } = await db.from('annual_report_log').select('id, user_name, action, note, changes, created_at').eq('report_id', reportId).order('created_at', { ascending: false })
  return (data ?? []) as ReportLogEntry[]
}

export async function writeReportLog(db: SupabaseClient, reportId: string, userId: string, userName: string, action: string, extra: { note?: string | null; changes?: object | null } = {}) {
  const { error } = await db.from('annual_report_log').insert({ report_id: reportId, user_id: userId, user_name: userName, action, note: extra.note ?? null, changes: extra.changes ?? null })
  if (error) console.error('[rocny-vykaz] história:', error.message)
}

/**
 * Zápis výkazu len vtedy, ak ho medzitým nikto nezmenil (verzia). Nový výkaz sa vloží.
 * Vracia null, ak zápis prehral súbeh (iná karta, úrad výkaz práve prijal).
 */
export async function writeReport(db: SupabaseClient, key: { parishId: string; year: number }, current: Report | null, patch: Record<string, unknown>): Promise<Report | null> {
  const row = { ...patch, updated_at: new Date().toISOString() }
  const q = current
    ? db.from('annual_reports').update({ ...row, version: current.version + 1 }).eq('id', current.id).eq('version', current.version)
    : db.from('annual_reports').insert({ ...row, parish_id: key.parishId, year: key.year })
  const { data, error } = await q.select(REPORT_COLS).maybeSingle()
  // 23505 = výkaz medzitým založila iná karta
  if (error && error.code !== '23505') throw new Error(`annual_reports: ${error.message}`)
  return (data as Report | null) ?? null
}

/** Meno do časovej pečiatky a histórie. */
export async function reportUserName(db: SupabaseClient, user: User): Promise<string> {
  const { data: c } = await db.from('clergy').select('title_before, first_name, last_name').eq('auth_user_id', user.id).maybeSingle()
  if (c) return [c.title_before, c.first_name, c.last_name].filter(Boolean).join(' ')
  const { data: r } = await db.from('user_roles').select('name').eq('id', user.id).not('name', 'is', null).limit(1)
  return (r?.[0]?.name as string | undefined)?.trim() || user.email || 'neznámy používateľ'
}
