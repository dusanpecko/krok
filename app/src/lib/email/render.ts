/**
 * Vykreslenie e-mailovej šablóny – zdieľané serverom (odoslanie) aj adminom (náhľad).
 * Bez tajných údajov, dá sa importovať aj na klienta.
 *
 * Syntax šablóny:
 *   {{premenna}}                     – hodnota (HTML-escapovaná)
 *   {{#premenna}}…{{/premenna}}      – blok sa zobrazí, ak je premenná vyplnená / pravdivá
 *   {{^premenna}}…{{/premenna}}      – blok sa zobrazí, ak NIE je
 */

export type EmailVariables = Record<string, string | number | boolean | null | undefined>

export type EmailTemplateKey =
  | 'donor_welcome'
  | 'donation_one_time'
  | 'donation_recurring'
  | 'donation_project'
  | 'donation_anonymous'
  | 'newsletter_welcome'
  | 'parish_box_gift'

export interface EmailTemplate {
  id: string
  template_key: string
  name: string
  description: string | null
  category: string
  subject: string
  body: string
  available_variables: string[]
  from_email: string
  from_name: string
  reply_to: string | null
  is_active: boolean
  sent_count: number
  last_sent_at: string | null
  updated_at: string
}

export const EMAIL_CATEGORY_LABELS: Record<string, string> = {
  account: 'Účet',
  donation: 'Dary',
  newsletter: 'Newsletter',
  clergy: 'Kňazská zóna',
  diocese: 'Web diecézy (podujatia)',
}

/** Šablóny diecézy (pozvánky na podujatia) majú hlavičku a pätičku Žilinskej diecézy, nie KROK. */
export type EmailBrand = 'krok' | 'dcza'
export const emailBrandOf = (category: string | null | undefined): EmailBrand => (category === 'diocese' ? 'dcza' : 'krok')

/** Popis premenných pre admin (čo znamenajú). */
export const EMAIL_VARIABLE_HELP: Record<string, string> = {
  first_name: 'Krstné meno',
  last_name: 'Priezvisko',
  full_name: 'Celé meno',
  email: 'E-mail príjemcu',
  variable_symbol: 'Variabilný symbol darcu',
  amount: 'Suma daru (napr. 20,00 €)',
  donation_date: 'Dátum daru',
  interval: '„každý mesiac“ / „každý rok“',
  next_payment_date: 'Dátum najbližšej pravidelnej platby',
  project_name: 'Názov výzvy',
  project_url: 'Odkaz na výzvu',
  parish_name: 'Názov farnosti (e-zvonček)',
  parish_url: 'Odkaz na stránku farnosti',
  profile_url: 'Odkaz na profil darcu',
  register_url: 'Odkaz na registráciu',
  site_url: 'Odkaz na web KROK',
  is_recurring: 'Blok len pri pravidelnom dare',
  is_registered: 'Blok len pre darcu s účtom',
  has_name: 'Blok len ak poznáme meno',
  category: 'Kategória dokumentu (kňazská zóna)',
  title: 'Názov dokumentu',
  doc_number: 'Číslo dokumentu (napr. obežníka)',
  summary: 'Krátky popis dokumentu',
  doc_url: 'Odkaz na dokument v kňazskej zóne',
  zone_url: 'Odkaz na kňazskú zónu',
  salutation: 'Oslovenie (napr. „Vážený pán farár“)',
  event_title: 'Názov podujatia',
  event_when: 'Dátum a miesto podujatia',
  rsvp_url: 'Osobný odkaz na prihlášku (aj na úpravu odpovede)',
  answers_html: 'Zhrnutie odpovedí z prihlášky – vložte ako {{{answers_html}}}',
  parishes: 'Farnosti, ku ktorým kňaz dostal prístup (podľa schematizmu)',
  parishes_added: 'Farnosti s novým prístupom – blok sa zobrazí, len ak nejaké sú',
  parishes_removed: 'Farnosti, ku ktorým prístup zanikol – blok sa zobrazí, len ak nejaké sú',
  role_label: 'Rola v správe farnosti (správca farnosti / editor stránky farnosti)',
  login_url: 'Odkaz na prihlásenie',
  form_title: 'Názov tlačiva (listu)',
  statement: 'Znenie potvrdenia',
  confirmed_at: 'Dátum a čas potvrdenia',
  year: 'Rok výkazu',
  deadline: 'Termín odovzdania',
  form_url: 'Odkaz na výkaz v kňazskej zóne',
  review_url: 'Odkaz na výkaz v administrácii',
  note: 'Poznámka úradu alebo dôvod žiadosti farára',
  submitted_at: 'Dátum a čas odoslania',
  submitted_by: 'Kto výkaz odoslal',
  changes_html: 'Zoznam zmien vo výkaze – vložte ako {{{changes_html}}}',
  corrected: 'Blok len pri odoslaní opravy',
  has_changes: 'Blok len ak sa údaje zmenili',
  unchanged: 'Blok len ak sa údaje nezmenili',
}

/** Ukážkové hodnoty pre náhľad a testovací e-mail. */
export const SAMPLE_EMAIL_VARIABLES: EmailVariables = {
  first_name: 'Mária',
  last_name: 'Nováková',
  full_name: 'Mária Nováková',
  email: 'maria.novakova@example.sk',
  variable_symbol: '11770123',
  amount: '20,00 €',
  donation_date: '6. októbra 2026',
  interval: 'každý mesiac',
  next_payment_date: '6. novembra 2026',
  project_name: 'Oprava strechy kostola',
  project_url: 'https://mojkrok.sk/vyzvy/ukazka',
  parish_name: 'Farnosť Rajec',
  parish_url: 'https://mojkrok.sk/farnosti/rajec',
  profile_url: 'https://mojkrok.sk/profil',
  register_url: 'https://mojkrok.sk/registracia',
  site_url: 'https://mojkrok.sk',
  is_recurring: true,
  is_registered: true,
  has_name: true,
  category: 'Obežníky',
  title: 'Obežník k Adventu a Vianociam',
  doc_number: '7/2026',
  summary: 'Pokyny k adventnej zbierke a sviatočným bohoslužbám.',
  doc_url: 'https://mojkrok.sk/knazska-zona/dokument/ukazka',
  zone_url: 'https://mojkrok.sk/knazska-zona',
  salutation: 'Vážený pán farár',
  event_title: 'Inaugurácia Mons. Petra Beňa, žilinského biskupa',
  event_when: 'sobota 28. novembra 2026, Katedrála Najsvätejšej Trojice v Žiline',
  rsvp_url: 'https://www.dcza.sk/podujatia/ukazka?k=ukazka',
  answers_html: '<ul><li><strong>Účasť na sv. omši:</strong> ÁNO</li><li><strong>Účasť na obede:</strong> ÁNO</li></ul>',
  parishes: 'Farnosť Nesluša',
  parishes_added: 'Farnosť Rajec',
  parishes_removed: 'Farnosť Nesluša',
  role_label: 'správca farnosti',
  login_url: 'https://www.dcza.sk/prihlasenie?redirect=%2Fmoja-farnost',
  form_title: 'Sväté omše na úmysel ordinára v roku 2027',
  statement: 'Zaväzujem sa do konca roka 2027 odslúžiť 20 svätých omší na úmysel ordinára.',
  confirmed_at: '5. 1. 2027 14:32',
  year: '2026',
  deadline: '15. januára 2027',
  form_url: 'https://www.dcza.sk/knazska-zona/vykaz',
  review_url: 'https://www.dcza.sk/admin/rocny-vykaz',
  note: 'Skontrolujte, prosím, počet kostolov.',
  submitted_at: '5. 1. 2027 14:32',
  submitted_by: 'Mgr. Ján Vzorový',
  changes_html: '<ul><li>Počet kostolov: 22 → <strong>2</strong></li></ul>',
  corrected: false,
  has_changes: true,
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function isTruthy(v: EmailVariables[string]): boolean {
  return v !== undefined && v !== null && v !== false && v !== '' && v !== 0
}

/**
 * Vizuálny editor ukladá značky blokov do samostatných odsekov (<p>{{#x}}</p>)
 * a k odkazom pridáva https:// (https://{{profile_url}}) – vyčistíme to.
 */
function normalizeEditorHtml(html: string): string {
  return html
    .replace(/<p>\s*(\{\{[#^/]\w+\}\})\s*<\/p>/g, '$1')
    .replace(/https?:\/\/(\{\{\w+\}\})/g, '$1')
    .replace(/%7B%7B(\w+)%7D%7D/gi, '{{$1}}')
}

export function renderTemplate(template: string, variables: EmailVariables, opts: { html: boolean }): string {
  let out = opts.html ? normalizeEditorHtml(template) : template

  // Podmienené bloky (opakovane – kvôli vnoreným blokom)
  const block = /\{\{([#^])(\w+)\}\}([\s\S]*?)\{\{\/\2\}\}/g
  for (let i = 0; i < 5; i++) {
    const next = out.replace(block, (_m, kind: string, key: string, content: string) =>
      (kind === '#') === isTruthy(variables[key]) ? content : ''
    )
    if (next === out) break
    out = next
  }

  // {{{premenna}}} – hotové HTML zostavené v kóde (napr. zhrnutie odpovedí); hodnoty v ňom kód už escapoval
  if (opts.html) {
    out = out.replace(/\{\{\{(\w+)\}\}\}/g, (_m, key: string) => {
      const v = variables[key]
      return v === undefined || v === null || typeof v === 'boolean' ? '' : String(v)
    })
  }

  // Neznáma / nevyplnená premenná → prázdny text (príjemca nesmie vidieť {{…}})
  out = out.replace(/\{\{(\w+)\}\}/g, (_m, key: string) => {
    const v = variables[key]
    if (v === undefined || v === null || typeof v === 'boolean') return ''
    return opts.html ? escapeHtml(String(v)) : String(v)
  })

  return opts.html ? out.replace(/<p>\s*<\/p>/g, '') : out.replace(/\s+/g, ' ').trim()
}

/** Obalí obsah šablóny do jednotnej hlavičky a pätičky KROK (inline štýly kvôli e-mailovým klientom). */
export function wrapEmailLayout(bodyHtml: string, opts: { siteUrl: string; preheader?: string; brand?: EmailBrand }): string {
  const siteUrl = escapeHtml(opts.siteUrl)
  const dcza = opts.brand === 'dcza'
  const header = dcza
    ? `<span style="font-size:22px;font-weight:900;letter-spacing:1px;">ŽILINSKÁ DIECÉZA</span>
          <span style="display:block;font-size:12px;color:#CBBB2D;letter-spacing:1px;text-transform:uppercase;margin-top:4px;">Biskupský úrad Žilina</span>`
    : `<span style="font-size:26px;font-weight:900;letter-spacing:2px;">KROK</span>
          <span style="display:block;font-size:12px;color:#CBBB2D;letter-spacing:1px;text-transform:uppercase;margin-top:4px;">Pastoračný fond Žilinskej diecézy</span>`
  const footer = dcza
    ? 'Biskupský úrad Žilina · Jána Kalinčiaka 1, 010 01 Žilina'
    : 'Pastoračný fond KROK · Žilinská diecéza · <a href="mailto:mojkrok@dcza.sk" style="color:#095096;">mojkrok@dcza.sk</a>'
  return `<!doctype html>
<html lang="sk">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
  .krok-body a { color: #095096; font-weight: 700; }
  .krok-body p { margin: 0 0 16px; }
  .krok-body h1, .krok-body h2, .krok-body h3 { color: #052342; margin: 0 0 12px; }
</style>
</head>
<body style="margin:0;padding:0;background:#f3f5f8;">
${opts.preheader ? `<div style="display:none;max-height:0;overflow:hidden;">${escapeHtml(opts.preheader)}</div>` : ''}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f5f8;">
  <tr><td align="center" style="padding:24px 12px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:16px;overflow:hidden;">
      <tr><td style="background:#052342;padding:24px 32px;">
        <a href="${siteUrl}" style="text-decoration:none;color:#ffffff;font-family:Arial,Helvetica,sans-serif;">
          ${header}
        </a>
      </td></tr>
      <tr><td class="krok-body" style="padding:32px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.6;color:#1f2937;">
${bodyHtml}
      </td></tr>
      <tr><td style="padding:20px 32px;background:#e2effb;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.5;color:#4b5563;">
        ${footer}<br>
        <a href="${siteUrl}" style="color:#095096;">${siteUrl.replace(/^https?:\/\//, '')}</a>
      </td></tr>
    </table>
  </td></tr>
</table>
</body>
</html>`
}
