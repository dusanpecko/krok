/**
 * Ročný výkaz farnosti (081) – Dáta pre Annuario Pontificio a Ročný výkaz pre MK SR.
 * Otázky podľa Google formulára za rok 2025. Bez serverových závislostí – používa ich
 * formulár, server (kontrola), export aj import. Kľúče otázok sú uložené v DB, nemeniť ich.
 */

export type YesNo = 'yes' | 'no'
/** Vykurovanie: vybrané možnosti + vlastný text („Iné“). */
export interface ChoiceAnswer {
  options: string[]
  other?: string
}
export type AnswerValue = number | YesNo | ChoiceAnswer | string | null
export type Answers = Record<string, AnswerValue | undefined>

export interface Question {
  id: string
  label: string
  type: 'number' | 'yesno' | 'choice' | 'text'
  hint?: string
  /** údaj, ktorý sa mení zriedka – predvyplní sa z minulého roka */
  carry?: boolean
  optional?: boolean
  options?: { id: string; label: string }[]
  multiple?: boolean
}

export interface Section {
  id: string
  title: string
  questions: Question[]
}

export const REPORT_TITLE = 'Dáta pre Annuario Pontificio a Ročný výkaz o Cirkvi a náboženskej spoločnosti pre MK SR'

const heating = (none: string) => [
  { id: 'gas', label: 'Plynové vykurovanie' },
  { id: 'electric', label: 'Elektrické vykurovanie' },
  { id: 'solid', label: 'Pevné palivo / pelety' },
  { id: 'heatpump', label: 'Tepelné čerpadlo' },
  { id: 'district', label: 'Centrálne teplo (teplovod, parovod)' },
  { id: 'none', label: none },
  { id: 'planned', label: 'Plánujem zmenu vykurovania' },
]

export const SECTIONS: Section[] = [
  {
    id: 'religious',
    title: 'Rehoľní bratia a rehoľné sestry',
    questions: [
      { id: 'monasteries_men', label: 'Mužské kláštory vo farnosti', type: 'yesno', carry: true },
      { id: 'monasteries_women', label: 'Ženské kláštory vo farnosti', type: 'yesno', carry: true },
      { id: 'religious_priests', label: 'Počet rehoľníkov kňazov vo farnosti', type: 'number', carry: true },
      { id: 'religious_brothers', label: 'Počet nekňazov rehoľníkov vo farnosti', type: 'number', carry: true },
      { id: 'novices_men', label: 'Počet novicov', hint: 'ak sú vo farnosti', type: 'number', carry: true },
      { id: 'sisters', label: 'Počet rehoľných sestier', type: 'number', carry: true },
      { id: 'novices_women', label: 'Počet noviciek', hint: 'ak sú vo farnosti', type: 'number', carry: true },
    ],
  },
  {
    id: 'masses',
    title: 'Sväté omše',
    questions: [
      { id: 'masses_sk', label: 'Počet svätých omší vo farnosti v slovenskom jazyku', type: 'number' },
      { id: 'masses_en', label: 'Počet svätých omší vo farnosti v anglickom jazyku', type: 'number' },
      { id: 'masses_de', label: 'Počet svätých omší vo farnosti v nemeckom jazyku', type: 'number' },
      { id: 'masses_other', label: 'Počet svätých omší vo farnosti v inom jazyku', type: 'number' },
      { id: 'communions', label: 'Počet rozdaných svätých prijímaní', type: 'number' },
      { id: 'first_communions', label: 'Počet prvoprijímajúcich osôb', type: 'number' },
      { id: 'organists', label: 'Počet organistov', type: 'number', carry: true },
      { id: 'cantors', label: 'Počet kantorov', type: 'number', carry: true },
    ],
  },
  {
    id: 'baptisms',
    title: 'Krsty',
    questions: [
      { id: 'baptisms_0_1', label: 'Počet krstov do 1. roka', type: 'number' },
      { id: 'baptisms_1_7', label: 'Počet krstov od 1. do 7. rokov', type: 'number' },
      { id: 'baptisms_7_14', label: 'Počet krstov od 7. do 14. rokov', type: 'number' },
      { id: 'baptisms_14_plus', label: 'Počet krstov nad 14. rokov', type: 'number' },
    ],
  },
  {
    id: 'confirmation',
    title: 'Sviatosť birmovania',
    questions: [
      { id: 'confirmed', label: 'Počet pobirmovaných', type: 'number' },
      { id: 'catechumens', label: 'Počet katechumenov', type: 'number' },
    ],
  },
  {
    id: 'marriages',
    title: 'Sobáše',
    questions: [
      { id: 'marriages_catholic', label: 'Počet sobášov medzi katolíkmi', type: 'number' },
      { id: 'marriages_mixta', label: 'Počet sobášov mixta religio', type: 'number' },
      { id: 'marriages_disparitas', label: 'Počet sobášov disparitas cultus', type: 'number' },
    ],
  },
  {
    id: 'anointing',
    title: 'Pomazanie chorých',
    questions: [{ id: 'anointings', label: 'Počet osôb, ktorým bolo udelené pomazanie chorých', type: 'number' }],
  },
  {
    id: 'funerals',
    title: 'Cirkevné pohreby',
    questions: [{ id: 'funerals', label: 'Počet cirkevných pohrebov', type: 'number' }],
  },
  {
    id: 'departures',
    title: 'Formálne vystúpenie z Katolíckej cirkvi',
    questions: [{ id: 'departures', label: 'Počet tých, ktorí formálne vystúpili z Katolíckej cirkvi', type: 'number' }],
  },
  {
    id: 'access',
    title: 'Informácie ohľadom bezbariérových vstupov',
    questions: [
      { id: 'accessible_churches', label: 'Počet kostolov s bezbariérovým vstupom', type: 'number', carry: true },
      { id: 'disabled_parking', label: 'Vyhradené parkovacie miesto pred kostolom pre ZŤP', type: 'yesno', carry: true },
      { id: 'accessible_office', label: 'Bezbariérový vstup do farského úradu', type: 'yesno', carry: true },
    ],
  },
  {
    id: 'churches',
    title: 'Kostoly a kaplnky',
    questions: [
      { id: 'churches', label: 'Počet kostolov', type: 'number', carry: true },
      { id: 'chapels', label: 'Počet kaplniek', type: 'number', carry: true },
      { id: 'heating_church', label: 'Akým spôsobom je v kostole zabezpečené vykurovanie?', hint: 'môžete označiť viac možností', type: 'choice', multiple: true, carry: true, options: heating('Kostol sa nevykuruje') },
      { id: 'heating_rectory', label: 'Akým spôsobom je zabezpečené vykurovanie na fare?', type: 'choice', carry: true, options: heating('Fara sa nevykuruje') },
      { id: 'note', label: 'Poznámka pre biskupský úrad', hint: 'nepovinné – napr. v akom inom jazyku boli sväté omše', type: 'text', optional: true },
    ],
  },
]

export const QUESTIONS: Question[] = SECTIONS.flatMap((s) => s.questions)
export const QUESTION_BY_ID = new Map(QUESTIONS.map((q) => [q.id, q]))

const MAX_NUMBER = 10_000_000
const MAX_TEXT = 2000

export const isChoice = (v: unknown): v is ChoiceAnswer => !!v && typeof v === 'object' && Array.isArray((v as ChoiceAnswer).options)

export function isEmpty(v: AnswerValue | undefined): boolean {
  if (v == null || v === '') return true
  return isChoice(v) && v.options.length === 0 && !v.other?.trim()
}

/** Prečistí odpovede z klienta: len známe otázky a platné hodnoty; neplatné vynechá. */
export function sanitizeAnswers(input: unknown): Answers {
  const src = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const out: Answers = {}
  for (const q of QUESTIONS) {
    const v = src[q.id]
    if (q.type === 'number') {
      if (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= MAX_NUMBER) out[q.id] = v
    } else if (q.type === 'yesno') {
      if (v === 'yes' || v === 'no') out[q.id] = v
    } else if (q.type === 'text') {
      if (typeof v === 'string' && v.trim()) out[q.id] = v.trim().slice(0, MAX_TEXT)
    } else if (isChoice(v)) {
      const allowed = q.options!.map((o) => o.id).filter((id) => v.options.includes(id))
      const other = typeof v.other === 'string' ? v.other.trim().slice(0, 300) : ''
      const options = q.multiple ? allowed : other ? [] : allowed.slice(0, 1)
      if (options.length || other) out[q.id] = other ? { options, other } : { options }
    }
  }
  return out
}

/** Povinné otázky bez odpovede. */
export const missingQuestions = (a: Answers): Question[] => QUESTIONS.filter((q) => !q.optional && isEmpty(a[q.id]))

/** Podozrivé hodnoty – len upozornenie, odoslanie neblokujú. Kľúč = otázka. */
export function answerWarnings(a: Answers, prev: Answers | null): Record<string, string> {
  const w: Record<string, string> = {}
  const num = (src: Answers | null, id: string) => (typeof src?.[id] === 'number' ? (src[id] as number) : null)
  for (const q of QUESTIONS) {
    if (q.type !== 'number') continue
    const now = num(a, q.id)
    const before = num(prev, q.id)
    if (now == null || before == null || Math.abs(now - before) <= 20) continue
    if (now > before * 3 || now * 3 < before) w[q.id] = `Výrazný rozdiel oproti minulému roku (${formatNumber(before)}). Skontrolujte, prosím, či je číslo správne.`
  }
  const churches = num(a, 'churches')
  const accessible = num(a, 'accessible_churches')
  if (churches != null && accessible != null && accessible > churches) w.accessible_churches = `Je ich viac ako všetkých kostolov vo farnosti (${churches}).`
  if (churches === 0) w.churches = 'Naozaj nie je vo farnosti žiadny kostol?'
  else if (churches != null && churches > 10) w.churches = 'Nezvyčajne vysoký počet kostolov. Kaplnky sa uvádzajú zvlášť.'
  return w
}

/** Predvyplnenie nového výkazu – len údaje, ktoré sa menia zriedka. */
export function prefillFrom(prev: Answers | null): Answers {
  if (!prev) return {}
  return sanitizeAnswers(Object.fromEntries(QUESTIONS.filter((q) => q.carry).map((q) => [q.id, prev[q.id]])))
}

export const formatNumber = (n: number) => n.toLocaleString('sk-SK')

/** Odpoveď ako text (čítanie, porovnanie, export). */
export function answerText(q: Question, v: AnswerValue | undefined): string {
  if (isEmpty(v)) return '—'
  if (typeof v === 'number') return formatNumber(v)
  if (q.type === 'yesno') return v === 'yes' ? 'áno' : 'nie'
  if (isChoice(v)) return [...v.options.map((id) => q.options?.find((o) => o.id === id)?.label ?? id), v.other].filter(Boolean).join(', ')
  return String(v)
}

/** Zmenené odpovede: { otázka: [pred, po] }. */
export function diffAnswers(before: Answers, after: Answers): Record<string, [AnswerValue, AnswerValue]> {
  const out: Record<string, [AnswerValue, AnswerValue]> = {}
  for (const q of QUESTIONS) {
    const x = before[q.id] ?? null
    const y = after[q.id] ?? null
    if (answerText(q, x) !== answerText(q, y)) out[q.id] = [x, y]
  }
  return out
}
