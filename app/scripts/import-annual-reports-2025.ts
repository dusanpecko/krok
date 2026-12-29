/**
 * Import ročných výkazov farností za rok 2025 z Google formulára (migrácia 081).
 *
 *   npx tsx scripts/import-annual-reports-2025.ts            → náhľad, nič nezapisuje
 *   npx tsx scripts/import-annual-reports-2025.ts --apply    → zápis do DB (po migrácii 081)
 *
 * Zdroj: data/Dáta pre Cenzus (odpovede).xlsx (mimo gitu). Ak farnosť odpovedala viackrát, platí
 * najnovšia odpoveď. Odpovede po 1. 7. 2026 sú test formulára (Fačkov, 18. 12. 2026) a vynechajú sa.
 * Výkazy sa uložia ako prijaté (zamknuté), skúšobná farnosť dostane vzorové údaje; existujúci výkaz za rok 2025 sa neprepíše.
 */
import path from 'path'
import * as dotenv from 'dotenv'
import * as ExcelJS from 'exceljs'
import { createClient } from '@supabase/supabase-js'
import { QUESTIONS, answerText, answerWarnings, sanitizeAnswers, type Answers, type AnswerValue, type ChoiceAnswer } from '../src/lib/annual-report/questions'

dotenv.config({ path: path.resolve(__dirname, '../.env.local'), quiet: true })

const FILE = path.resolve(__dirname, '../../data/Dáta pre Cenzus (odpovede).xlsx')
const APPLY = process.argv.includes('--apply')
const YEAR = 2025
const TEST_AFTER = Date.parse('2026-07-01')

/** Otázka → stĺpec v Exceli (formulár sa počas zberu menil, niektoré stĺpce sú prázdne). */
const COL: Record<string, number> = {
  monasteries_men: 3, monasteries_women: 4, religious_priests: 5, religious_brothers: 35, novices_men: 36, sisters: 38, novices_women: 39,
  masses_sk: 10, masses_en: 32, masses_de: 33, masses_other: 34, communions: 46, first_communions: 47, organists: 51, cantors: 52,
  baptisms_0_1: 14, baptisms_1_7: 15, baptisms_7_14: 16, baptisms_14_plus: 17, confirmed: 18, catechumens: 48,
  marriages_catholic: 22, marriages_mixta: 23, marriages_disparitas: 24, anointings: 20, funerals: 21, departures: 25,
  accessible_churches: 28, disabled_parking: 29, accessible_office: 41, churches: 43, chapels: 50, heating_church: 49, heating_rectory: 45,
}
/** Kontrola, že stĺpce sedia (začiatok hlavičky). */
const HEAD: Record<string, string> = {
  religious_brothers: 'Počet nekňazov', sisters: 'Počet reh. sestier', masses_other: 'Počet svätých omší vo farnosti v inom', communions: 'Počet rozdaných', organists: 'Počet organistov',
  cantors: 'Počet kantorov', confirmed: 'Počet pobirmovaných', anointings: 'Počet osôb, ktorým', churches: 'Počet kostolov', chapels: 'Počet kaplniek', heating_church: 'Akým spôsobom je v kostole', heating_rectory: 'Akým spôsobom je zabezpečené',
}

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const parishKey = (s: string) => {
  const n = norm(s).replace(/^farnost /, '')
  return n.includes('dobreho pastiera') ? 'dobreho pastiera' : n
}

function parseNumber(raw: string): number | null {
  const s = norm(raw)
  if (/^-+$/.test(raw.trim()) || /^(0|o|sine|nie|nie su|nie je|nemam|ziad\S*)$/.test(s)) return 0
  if (s === 'jeden') return 1
  if (s === 'dvaja') return 2
  // „18.500“, „39. 700“, „17.500 ks“ – bodka oddeľuje tisíce
  const thousands = raw.match(/(\d{1,3})\.\s?(\d{3})(?!\d)/)
  if (thousands) return Number(thousands[1] + thousands[2])
  const m = raw.match(/\d+/)
  return m ? Number(m[0]) : null
}

function parseHeating(raw: string): ChoiceAnswer {
  const s = norm(raw)
  const options = [
    [/plyn(ov|$| )/.test(s) && !/splyn/.test(s), 'gas'],
    [/elektr/.test(s), 'electric'],
    [/pelet|drev|biomasa|tuhe|pevne|uhlie|splyn/.test(s), 'solid'],
    [/tepeln\S* cerpadl/.test(s), 'heatpump'],
    [/parovod|teplovod |centraln|gge/.test(s), 'district'],
    [/nevykuruje/.test(s), 'none'],
    [/planujem/.test(s), 'planned'],
  ].filter(([on]) => on).map(([, id]) => id as string)
  return options.length ? { options } : { options: [], other: raw.trim() }
}
/** Presné možnosti formulára – pri nich sa pôvodný text neukladá. */
const EXACT_HEATING = /^(Plynové vykurovanie|Elektrické vykurovanie|Kostol sa nevykuruje|Plánujem zmenu vykurovania)$/

function cellText(cell: ExcelJS.Cell): string {
  const v = cell.value
  if (v == null) return ''
  if (typeof v === 'object' && 'richText' in v) return v.richText.map((t) => t.text).join('')
  return String(v)
}

async function main() {
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.readFile(FILE)
  const ws = wb.worksheets[0]
  for (const [id, head] of Object.entries(HEAD)) {
    if (!cellText(ws.getRow(1).getCell(COL[id])).trim().startsWith(head)) throw new Error(`Stĺpec ${COL[id]} nie je „${head}“ – zmenil sa formát súboru.`)
  }

  type Row = { parish: string; at: Date; answers: Answers; original: Record<string, string> }
  const byParish = new Map<string, Row>()
  const skipped: string[] = []
  const converted: string[] = []
  ws.eachRow((r, i) => {
    const parish = cellText(r.getCell(2)).trim()
    if (i === 1 || !parish) return
    // čas v tabuľke je miestny; všetky ostré odpovede sú zo zimného času (UTC+1)
    const at = new Date((r.getCell(1).value as Date).getTime() - 3_600_000)
    if (at.getTime() > TEST_AFTER) return void skipped.push(`${parish} ${at.toISOString()} – test formulára`)
    const raw: Record<string, AnswerValue> = {}
    const original: Record<string, string> = {}
    for (const q of QUESTIONS) {
      const col = COL[q.id]
      if (!col) continue
      const cell = r.getCell(col)
      const text = cellText(cell).trim()
      if (q.type === 'number') {
        raw[q.id] = typeof cell.value === 'number' ? cell.value : parseNumber(text)
        if (typeof cell.value !== 'number') {
          // obyčajná nula inak zapísaná nie je zaujímavá, ostatné si necháme v pôvodnom znení
          if (raw[q.id] !== 0) original[q.id] = text
          converted.push(`${parish} | ${q.label} | „${text}“ → ${raw[q.id] ?? 'PRÁZDNE'}`)
        }
      } else if (q.type === 'yesno') raw[q.id] = /^[áa]no$/i.test(text) ? 'yes' : /^nie$/i.test(text) ? 'no' : null
      else if (q.type === 'choice') {
        const h = parseHeating(text)
        // na fare bola jediná možnosť; kombinácia sa uloží ako „Iné“
        raw[q.id] = !q.multiple && h.options.length > 1 ? { options: [], other: text } : h
        if (!text.split(', ').every((t) => EXACT_HEATING.test(t))) {
          original[q.id] = text
          converted.push(`${parish} | ${q.label} | „${text}“ → ${answerText(q, raw[q.id])}`)
        }
      }
    }
    const key = parishKey(parish)
    const prev = byParish.get(key)
    if (prev) skipped.push(`${parish} ${(prev.at < at ? prev.at : at).toISOString()} – nahradila novšia odpoveď`)
    if (!prev || prev.at < at) byParish.set(key, { parish, at, answers: sanitizeAnswers(raw), original })
  })

  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  const { data: parishes, error } = await db.from('parishes').select('id, name').eq('kind', 'parish').eq('is_active', true).eq('is_demo', false)
  if (error || !parishes) throw new Error(error?.message)
  const idOf = new Map(parishes.map((p) => [parishKey(p.name), p.id as string]))
  const unmatched = [...byParish.values()].filter((r) => !idOf.has(parishKey(r.parish))).map((r) => r.parish)
  const without = parishes.filter((p) => !byParish.has(parishKey(p.name))).map((p) => p.name)

  console.log(`Prevedené odpovede (${converted.length}):\n  ${converted.join('\n  ')}`)
  console.log(`\nVynechané (${skipped.length}):\n  ${skipped.join('\n  ')}`)
  console.log('\nNa overenie:')
  for (const r of byParish.values()) {
    for (const [id, w] of Object.entries(answerWarnings(r.answers, null))) console.log(`  ${r.parish} | ${id} = ${r.answers[id]} | ${w}`)
    for (const q of QUESTIONS) if (!q.optional && r.answers[q.id] == null) console.log(`  ${r.parish} | ${q.label} | PRÁZDNE (pôvodne „${r.original[q.id] ?? ''}“)`)
  }
  console.log(`\nVýkazov: ${byParish.size}, farností v DB: ${parishes.length}, nespárované: ${unmatched.join(', ') || 'žiadne'}, bez výkazu: ${without.join(', ') || 'žiadne'}`)
  if (unmatched.length) throw new Error('Nespárované farnosti – import sa nespustí.')
  if (!APPLY) return console.log('\nNÁHĽAD – nič sa nezapísalo. Zápis: --apply')

  const rows = [...byParish.values()].map((r) => ({
    year: YEAR, parish_id: idOf.get(parishKey(r.parish))!, status: 'verified', answers: r.answers, original: Object.keys(r.original).length ? r.original : null,
    source: 'import', submitted_at: r.at.toISOString(), submitted_name: 'Google formulár', verified_at: null,
  }))
  // skúšobná farnosť dostane kópiu Fačkova, aby bolo v náhľade vidno predvyplnenie; source = 'web' → pri otvorení ročníka sa zmaže
  const { data: demo } = await db.from('parishes').select('id').eq('is_demo', true)
  const sample = byParish.get(parishKey('Fačkov'))!
  for (const d of demo ?? []) rows.push({ ...rows[0], parish_id: d.id, answers: sample.answers, original: null, source: 'web', submitted_at: sample.at.toISOString(), submitted_name: 'Skúšobné údaje' })
  const { data: saved, error: insErr } = await db.from('annual_reports').upsert(rows, { onConflict: 'year,parish_id', ignoreDuplicates: true }).select('id')
  if (insErr) throw new Error(insErr.message)
  const { error: logErr } = await db.from('annual_report_log').insert((saved ?? []).map((s) => ({ report_id: s.id, action: 'import' })))
  if (logErr) throw new Error(logErr.message)
  console.log(`\nZapísané: ${saved?.length ?? 0} (už existujúce sa neprepísali: ${rows.length - (saved?.length ?? 0)})`)
}

main().catch((e) => {
  console.error(e.message)
  process.exit(1)
})
