import { formatDateTime, formatDay, todaySk } from '@/lib/annual-report/types'

/** Tlačivá pre kňazov s potvrdením cez Google (083). Bezpečné aj pre klienta. */
export { formatDateTime, formatDay, todaySk }

export type FormStatus = 'preview' | 'open' | 'closed'
export type Via = 'google' | 'paper'
/** záväzok na začiatku roka | odslúžené na konci roka */
export type Purpose = 'pledge' | 'fulfil'

export interface FormVariant {
  label: string
  ref_no: string
  count: number
  letter: string
  pledge: string
}

export interface ClergyForm {
  id: string
  slug: string
  year: number
  title: string
  letter_date: string
  signed_by: string
  deadline: string
  status: FormStatus
  preview_users: string[]
  variants: Record<string, FormVariant>
  ask_fulfilment: boolean
}

/** Presné znenie, ktoré sa potvrdzuje – ukladá sa k potvrdeniu. */
export interface FormDocument {
  title: string
  ref_no: string
  letter_date: string
  addressee: string
  letter: string
  signed_by: string
  pledge: string
}

export interface Recipient {
  id: string
  form_id: string
  clergy_id: string | null
  test_user: string | null
  variant: string
  full_name: string
  last_name: string
  salutation: string
  role_text: string | null
  parish_text: string | null
  deanery_text: string | null
  invited_at: string | null
  reminded_at: string | null
  confirmed_at: string | null
  confirmed_via: Via | null
  confirmed_email: string | null
  document: FormDocument | null
  fulfilled_at: string | null
  fulfilled_via: Via | null
  fulfilled_email: string | null
}

export const formHref = (slug: string) => `/knazska-zona/tlaciva/${slug}`

export const printHref = (recipientId: string) => `/list-tlac?id=${recipientId}`

export const fill = (text: string, form: ClergyForm, v: FormVariant) =>
  text.replaceAll('{{rok}}', String(form.year)).replaceAll('{{pocet}}', String(v.count)).replaceAll('{{termin}}', formatDay(form.deadline))

export function buildDocument(form: ClergyForm, r: Recipient): FormDocument {
  const v = form.variants[r.variant]
  return {
    title: form.title,
    ref_no: v.ref_no,
    letter_date: form.letter_date,
    addressee: [[r.salutation, r.full_name].filter(Boolean).join(' '), r.role_text, r.parish_text].filter(Boolean).join(', '),
    letter: fill(v.letter, form, v),
    signed_by: form.signed_by,
    pledge: fill(v.pledge, form, v),
  }
}

export const fulfilStatement = (form: ClergyForm, r: Recipient) =>
  `Potvrdzujem, že som v roku ${form.year} odslúžil ${form.variants[r.variant].count} svätých omší na úmysel ordinára.`

export const canPledge = (form: ClergyForm, r: Recipient) => form.status !== 'closed' && !r.confirmed_at
export const canFulfil = (form: ClergyForm, r: Recipient) => form.status !== 'closed' && form.ask_fulfilment && !!r.confirmed_at && !r.fulfilled_at
export const needsAction = (x: { form: ClergyForm; recipient: Recipient }) => canPledge(x.form, x.recipient) || canFulfil(x.form, x.recipient)

/** Kódy v adrese po návrate z Googlu. */
export const CONFIRM_MESSAGES: Record<string, string> = {
  zrusene: 'Overenie cez Google nebolo dokončené. Skúste to, prosím, znova.',
  ucet: 'Vybrali ste iný účet Google, než je ten Váš v kňazskej zóne. Nič sa nepotvrdilo – skúste to znova a vyberte svoj diecézny účet.',
  vyprsane: 'Overenie trvalo príliš dlho alebo sa znenie listu medzitým zmenilo. Prečítajte si list a potvrďte ho znova.',
  chyba: 'Potvrdenie sa nepodarilo uložiť. Skúste to, prosím, znova.',
}
