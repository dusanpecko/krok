/**
 * Zoznam kňazov pre „Sväté omše na úmysel ordinára 2027“ z data/umysli/Na úmysel ordinára.xlsx.
 * Hárok „farári“ = 20 omší, „f. vikári“ = 10. Kňaz sa páruje podľa pracovného e-mailu v registri,
 * pri preklepe v e-maile podľa jedinečného mena (vypíše sa).
 * Spustenie (z app/): npx tsx --env-file=.env.local scripts/import-umysly-2027.ts [--apply]
 */
import path from 'node:path'
import * as ExcelJS from 'exceljs'
import { createClient } from '@supabase/supabase-js'

const SLUG = 'umysly-2027'
const FILE = path.resolve(process.cwd(), '../data/umysli/Na úmysel ordinára.xlsx')
const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)

async function all<T>(table: string, cols: string): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from(table).select(cols).order('id').range(from, from + 999)
    if (error) throw new Error(`${table}: ${error.message}`)
    out.push(...(data as unknown as T[]))
    if (data.length < 1000) return out
  }
}

type Clergy = { id: string; first_name: string; last_name: string; title_before: string | null; title_after: string | null; salutation: string | null; work_email: string | null; category: string; status: string }
type Assignment = { clergy_id: string; kind: string; role: string; is_primary: boolean; date_to: string | null; year_to: number | null; parishes: { name: string; deaneries: { name: string } | null } | null }

async function main() {
  const apply = process.argv.includes('--apply')
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.readFile(FILE)
  const [clergy, assignments] = await Promise.all([
    all<Clergy>('clergy', 'id, first_name, last_name, title_before, title_after, salutation, work_email, category, status'),
    all<Assignment>('clergy_assignments', 'id, clergy_id, kind, role, is_primary, date_to, year_to, parishes(name, deaneries(name))'),
  ])
  const byEmail = new Map(clergy.flatMap((c) => (c.work_email ? [[c.work_email.toLowerCase(), c] as const] : [])))
  const rows: Record<string, unknown>[] = []
  const problems: string[] = []
  for (const [sheet, variant, col] of [['farári', 'farar', 4], ['f. vikári', 'kaplan', 3]] as const) {
    const ws = wb.getWorksheet(sheet)
    if (!ws) throw new Error(`Chýba hárok ${sheet}`)
    ws.eachRow((row, i) => {
      if (i === 1) return
      const email = row.getCell(col).text.trim().toLowerCase()
      const label = `${row.getCell(1).text.trim()} ${row.getCell(2).text.trim()}`
      if (!email && !label.trim()) return
      const named = clergy.filter((x) => x.category === 'priest' && x.status === 'active' && `${x.first_name} ${x.last_name}` === label)
      const c = byEmail.get(email) ?? (named.length === 1 ? named[0] : undefined)
      if (c && c.work_email?.toLowerCase() !== email) console.log(`podľa mena: ${label} – Excel ${email}, register ${c.work_email}`)
      if (!c || c.category !== 'priest' || c.status !== 'active') return void problems.push(`${sheet}: ${label} (${email})`)
      const current = assignments.filter((a) => a.clergy_id === c.id && a.kind === 'parish' && !a.date_to && !a.year_to)
      const main = current.sort((a, b) => Number(b.is_primary) - Number(a.is_primary))[0]
      rows.push({
        clergy_id: c.id, variant,
        full_name: [c.title_before, c.first_name, c.last_name].filter(Boolean).join(' ') + (c.title_after ? `, ${c.title_after}` : ''),
        last_name: c.last_name, salutation: c.salutation ?? '',
        role_text: main?.role ?? (variant === 'farar' ? row.getCell(3).text.trim() || null : null),
        parish_text: main?.parishes?.name ?? null, deanery_text: main?.parishes?.deaneries?.name ?? null,
      })
    })
  }
  const n = (v: string) => rows.filter((r) => r.variant === v).length
  console.log(`farári ${n('farar')}, kapláni ${n('kaplan')}, omší ${n('farar') * 20 + n('kaplan') * 10}`)
  console.log('bez farnosti:', rows.filter((r) => !r.parish_text).map((r) => r.full_name).join('; ') || '–')
  console.log('bez oslovenia:', rows.filter((r) => !r.salutation).length)
  if (problems.length || new Set(rows.map((r) => r.clergy_id)).size !== rows.length) throw new Error(`Nespárované alebo duplicitné: ${problems.join(', ')}`)
  if (!apply) return console.log('Skúšobný beh – zápis s --apply')
  const { data: form, error } = await db.from('clergy_forms').select('id, status').eq('slug', SLUG).single()
  if (error) throw new Error(error.message)
  const { data, error: insError } = await db.from('clergy_form_recipients').upsert(rows.map((r) => ({ ...r, form_id: form.id })), { onConflict: 'form_id,clergy_id', ignoreDuplicates: true }).select('id')
  if (insError) throw new Error(insError.message)
  console.log(`Zapísané: ${data.length}`)
}

main().catch((e) => {
  console.error(e.message)
  process.exit(1)
})
