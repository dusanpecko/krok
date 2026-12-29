'use client'

import { useMemo, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { FileCheck2, FileSpreadsheet, Mail, Plus, Printer, Rocket, Save, Trash2 } from 'lucide-react'
import { btnPrimary, btnSecondary, cardCls, checkboxCls, Field, inputCls, Notice } from '@/components/admin/projects/ui'
import { formHref, formatDateTime, formatDay, printHref } from '@/lib/clergy-forms/types'
import { addRecipient, createNextForm, exportFormXlsx, openForm, removeRecipient, saveForm, sendFormEmails, setPaper, type FormsOverview, type RecipientRow } from '@/app/admin/tlaciva/actions'

type Filter = 'waiting' | 'confirmed' | 'all'
type Msg = { kind: 'success' | 'error' | 'info'; text: string } | null

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const FILTERS: [Filter, string][] = [['waiting', 'Čakáme'], ['confirmed', 'Potvrdené'], ['all', 'Všetci']]
const smallBtn = 'px-3 py-1.5 rounded-lg text-xs font-bold border border-gray-200 text-gray-700 hover:bg-gray-50 disabled:opacity-50 cursor-pointer'

export default function ClergyFormsAdmin({ data }: { data: FormsOverview }) {
  const { form, forms, rows, prepared } = data
  const router = useRouter()
  const [filter, setFilter] = useState<Filter>('all')
  const [variant, setVariant] = useState('')
  const [deanery, setDeanery] = useState('')
  const [search, setSearch] = useState('')
  const [deadline, setDeadline] = useState(form.deadline)
  const [closed, setClosed] = useState(form.status === 'closed')
  const [askFulfilment, setAskFulfilment] = useState(form.ask_fulfilment)
  const [title, setTitle] = useState(form.title)
  const [letterDate, setLetterDate] = useState(form.letter_date)
  const [signedBy, setSignedBy] = useState(form.signed_by)
  const [variants, setVariants] = useState(() => Object.fromEntries(Object.entries(form.variants).map(([k, v]) => [k, { ref_no: v.ref_no, count: String(v.count), letter: v.letter, pledge: v.pledge }])))
  const editVariant = (k: string, patch: Partial<(typeof variants)[string]>) => setVariants({ ...variants, [k]: { ...variants[k], ...patch } })
  const [newEmail, setNewEmail] = useState('')
  const [newVariant, setNewVariant] = useState(Object.keys(form.variants)[0])
  const [msg, setMsg] = useState<Msg>(null)
  const [pending, start] = useTransition()

  const real = rows.filter((r) => !r.test)
  const confirmed = real.filter((r) => r.confirmed_at)
  const masses = (list: RecipientRow[]) => list.reduce((n, r) => n + form.variants[r.variant].count, 0)
  const waiting = real.filter((r) => !r.confirmed_at || (form.ask_fulfilment && !r.fulfilled_at))
  const toInvite = real.filter((r) => r.has_account && !r.confirmed_at && !r.invited_at)
  const noAccount = real.filter((r) => !r.has_account)
  const deaneries = useMemo(() => [...new Set(rows.flatMap((r) => (r.deanery_text ? [r.deanery_text] : [])))].sort((a, b) => a.localeCompare(b, 'sk')), [rows])
  const shown = rows
    .filter((r) => filter === 'all' || (filter === 'confirmed') === !!r.confirmed_at)
    .filter((r) => (!variant || r.variant === variant) && (!deanery || r.deanery_text === deanery))
    .filter((r) => norm(`${r.full_name} ${r.parish_text ?? ''}`).includes(norm(search)))
  const counts: Record<Filter, number> = { waiting: rows.filter((r) => !r.confirmed_at).length, confirmed: rows.filter((r) => r.confirmed_at).length, all: rows.length }

  function run<T extends { success: boolean; error?: string }>(fn: () => Promise<T>, ok: string | ((r: Extract<T, { success: true }>) => Msg)) {
    start(async () => {
      setMsg(null)
      try {
        const res = await fn()
        if (!res.success) setMsg({ kind: 'error', text: res.error ?? 'Akcia zlyhala.' })
        else setMsg(typeof ok === 'string' ? { kind: 'success', text: ok } : ok(res as Extract<T, { success: true }>))
        router.refresh()
      } catch {
        setMsg({ kind: 'error', text: 'Akcia zlyhala. Obnovte stránku a skontrolujte stav.' })
      }
    })
  }

  const email = (kind: 'invite' | 'reminder', n: number) => {
    if (!window.confirm(`${kind === 'invite' ? 'Poslať výzvu na potvrdenie' : 'Poslať pripomienku'} e-mailom? Počet kňazov: ${n}.`)) return
    run(() => sendFormEmails(form.id, kind), (r) => ({
      kind: r.failed || r.without.length ? 'info' : 'success',
      text: `Odoslané: ${r.sent}.${r.failed ? ` Neodoslané: ${r.failed}.` : ''}${r.without.length ? ` Bez účtu v kňazskej zóne: ${r.without.join(', ')}.` : ''}`,
    }))
  }
  const onExport = () =>
    run(() => exportFormXlsx(form.id), (r) => {
      const url = URL.createObjectURL(new Blob([Uint8Array.from(atob(r.base64), (c) => c.charCodeAt(0))], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
      Object.assign(document.createElement('a'), { href: url, download: r.fileName }).click()
      URL.revokeObjectURL(url)
      return null
    })

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-gray-900 flex items-center gap-2">
            <FileCheck2 className="text-blue-600" /> {form.title}
          </h1>
          <p className="text-gray-500 mt-1">Potvrdenie kňazov cez Google · termín {formatDay(form.deadline)}{form.status === 'closed' && ' · uzavreté'}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {forms.length > 1 && (
            <select aria-label="Tlačivo" value={form.id} onChange={(e) => router.push(`/admin/tlaciva?id=${e.target.value}`)} className="px-4 py-2.5 rounded-xl border border-gray-200 bg-white text-sm font-black text-gray-900">
              {forms.map((f) => <option key={f.id} value={f.id}>{f.title}</option>)}
            </select>
          )}
          <button type="button" onClick={onExport} disabled={pending} className={btnSecondary}><FileSpreadsheet size={15} /> Export do Excelu</button>
          {form.status === 'open' && toInvite.length > 0 && <button type="button" onClick={() => email('invite', toInvite.length)} disabled={pending} className={btnPrimary}><Mail size={15} /> Poslať výzvu ({toInvite.length})</button>}
          {form.status === 'open' && !toInvite.length && waiting.length > 0 && <button type="button" onClick={() => email('reminder', waiting.length)} disabled={pending} className={btnSecondary}><Mail size={15} /> Poslať pripomienku ({waiting.length})</button>}
        </div>
      </div>

      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
      {prepared && (
        <Notice kind="info">
          <p>Zoznam je prevzatý z minulého roka, funkcie a farnosti sú podľa registra. Doplňte číslo listu a skontrolujte dátum.</p>
          {prepared.moved.length > 0 && <p className="mt-1">Zmenená skupina: {prepared.moved.join('; ')}.</p>}
          {prepared.left.length > 0 && <p className="mt-1">Vynechaní, už nie sú v službe: {prepared.left.join('; ')}.</p>}
          {prepared.missing.length > 0 && <p className="mt-1">Diecézni kňazi s funkciou vo farnosti, ktorí v zozname neboli (ak majú povinnosť, pridajte ich): {prepared.missing.join('; ')}.</p>}
        </Notice>
      )}

      {form.status === 'preview' && (
        <div className="rounded-2xl bg-amber-50 border border-amber-200 p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="text-sm text-amber-900 max-w-2xl">
            <p className="font-black">Skúšobný režim</p>
            <p>
              List zatiaľ vidia len určení administrátori. Pohľad kňaza si vyskúšate <Link href={formHref(form.slug)} className="font-bold underline">v kňazskej zóne</Link>. Kňazi zatiaľ nič nevidia ani nedostali.
            </p>
          </div>
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              if (window.confirm(`Sprístupniť list kňazom v zozname (${real.length})?\n\nZnenie listu sa už nebude dať zmeniť a skúšobné potvrdenia sa zmažú. E-maily sa ešte nepošlú.`)) run(() => openForm(form.id), 'List je sprístupnený kňazom. Teraz môžete poslať výzvu e-mailom.')
            }}
            className={btnPrimary}
          >
            <Rocket size={16} /> Sprístupniť kňazom
          </button>
        </div>
      )}

      <dl className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          ['Potvrdilo', `${confirmed.length} z ${real.length}`],
          ['Prisľúbené sv. omše', `${masses(confirmed).toLocaleString('sk-SK')} z ${masses(real).toLocaleString('sk-SK')}`],
          ['Cez Google / na papieri', `${confirmed.filter((r) => r.confirmed_via === 'google').length} / ${confirmed.filter((r) => r.confirmed_via === 'paper').length}`],
          form.ask_fulfilment ? ['Odslúžené potvrdilo', `${real.filter((r) => r.fulfilled_at).length} z ${real.length}`] : ['Bez účtu v zóne', String(noAccount.length)],
        ].map(([k, v]) => (
          <div key={k} className="rounded-2xl bg-white border border-gray-100 p-5">
            <dt className="text-xs font-bold text-gray-500">{k}</dt>
            <dd className="mt-1 text-xl font-black text-gray-900 tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>

      <div className={cardCls}>
        <div className="flex flex-wrap items-center gap-3 mb-4">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter">
            {FILTERS.map(([key, label]) => (
              <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)} className={`px-4 py-2 rounded-xl text-sm font-bold cursor-pointer ${filter === key ? 'bg-blue-600 text-white' : 'text-gray-600 hover:bg-gray-50'}`}>
                {label} <span className="opacity-60">{counts[key]}</span>
              </button>
            ))}
          </div>
          <select aria-label="Skupina" value={variant} onChange={(e) => setVariant(e.target.value)} className="px-3 py-2 rounded-xl border border-gray-200 text-sm">
            <option value="">Všetky skupiny</option>
            {Object.entries(form.variants).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
          <select aria-label="Dekanát" value={deanery} onChange={(e) => setDeanery(e.target.value)} className="px-3 py-2 rounded-xl border border-gray-200 text-sm">
            <option value="">Všetky dekanáty</option>
            {deaneries.map((d) => <option key={d}>{d}</option>)}
          </select>
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Meno alebo farnosť…" className="px-4 py-2 rounded-xl border border-gray-200 text-sm w-full sm:w-56" />
        </div>
        <ul className="divide-y divide-gray-100">
          {shown.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 px-2">
              <span className="flex-1 min-w-[220px]">
                <span className="block font-bold text-gray-900">
                  {r.full_name}
                  {r.test && <span className="ml-2 text-xs text-amber-700">skúšobný{r.variant === 'farar' ? ' (list farára)' : ' (list kaplána)'}</span>}
                  {!r.has_account && <span className="ml-2 text-xs text-red-700">bez účtu v zóne</span>}
                </span>
                <span className="block text-xs text-gray-500">{[r.role_text, r.parish_text, r.deanery_text, `${form.variants[r.variant].count} sv. omší`].filter(Boolean).join(' · ')}</span>
              </span>
              <span className="text-xs text-right">
                {r.confirmed_at ? (
                  <span className="font-bold text-green-700">✓ {r.confirmed_via === 'google' ? 'Google' : 'papier'} · {formatDateTime(r.confirmed_at)}</span>
                ) : (
                  <span className="text-gray-500">{r.reminded_at ? `pripomienka ${formatDateTime(r.reminded_at)}` : r.invited_at ? `výzva ${formatDateTime(r.invited_at)}` : 'čaká'}</span>
                )}
                {r.fulfilled_at && <span className="block font-bold text-green-700">✓ odslúžené · {formatDateTime(r.fulfilled_at)}</span>}
              </span>
              <span className="flex flex-wrap gap-2">
                <a href={printHref(r.id)} target="_blank" rel="noopener" aria-label={`Vytlačiť list: ${r.full_name}`} title="Vytlačiť list" className={smallBtn}><Printer size={13} /></a>
                {!r.confirmed_at && <button type="button" disabled={pending} className={smallBtn} onClick={() => run(() => setPaper(form.id, r.id, 'pledge', true), `Návratka zapísaná: ${r.full_name}.`)}>Prišla na papieri</button>}
                {r.confirmed_via === 'paper' && !r.fulfilled_at && <button type="button" disabled={pending} className={smallBtn} onClick={() => window.confirm(`Zrušiť zapísanú návratku: ${r.full_name}?`) && run(() => setPaper(form.id, r.id, 'pledge', false), `Návratka zrušená: ${r.full_name}.`)}>Zrušiť návratku</button>}
                {form.ask_fulfilment && r.confirmed_at && !r.fulfilled_at && <button type="button" disabled={pending} className={smallBtn} onClick={() => run(() => setPaper(form.id, r.id, 'fulfil', true), `Odslúženie zapísané: ${r.full_name}.`)}>Odslúžené (papier)</button>}
                {r.fulfilled_via === 'paper' && <button type="button" disabled={pending} className={smallBtn} onClick={() => run(() => setPaper(form.id, r.id, 'fulfil', false), `Zápis o odslúžení zrušený: ${r.full_name}.`)}>Zrušiť odslúženie</button>}
                {!r.confirmed_at && !r.test && <button type="button" disabled={pending} aria-label={`Odstrániť zo zoznamu: ${r.full_name}`} className={smallBtn} onClick={() => window.confirm(`Odstrániť zo zoznamu: ${r.full_name}?`) && run(() => removeRecipient(form.id, r.id), `Odstránené: ${r.full_name}.`)}><Trash2 size={13} /></button>}
              </span>
            </li>
          ))}
          {!shown.length && <li className="py-8 text-center text-sm text-gray-500">Nikto nezodpovedá výberu.</li>}
        </ul>
        <div className="mt-4 pt-4 border-t border-gray-100 flex flex-wrap items-end gap-3">
          <Field label="Pridať kňaza" hint="Pracovný e-mail z registra">
            <input type="email" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} placeholder="meno.priezvisko@dcza.sk" className={inputCls} />
          </Field>
          <select aria-label="Skupina nového kňaza" value={newVariant} onChange={(e) => setNewVariant(e.target.value)} className="px-3 py-3 rounded-xl border border-gray-200 text-sm">
            {Object.entries(form.variants).map(([k, v]) => <option key={k} value={k}>{v.label} ({v.count})</option>)}
          </select>
          <button type="button" disabled={pending || !newEmail.trim()} className={btnSecondary} onClick={() => run(() => addRecipient(form.id, { email: newEmail, variant: newVariant }), (r) => { setNewEmail(''); return { kind: 'success', text: `Pridané: ${r.name}.` } })}>
            <Plus size={14} /> Pridať
          </button>
        </div>
      </div>

      <details className={cardCls}>
        <summary className="font-black text-gray-900 cursor-pointer">Znenie listu a nastavenie</summary>
        <div className="mt-4 space-y-6">
          <p className="text-sm text-gray-500">
            {form.status === 'preview' ? 'Doplní sa automaticky: {{rok}}, {{pocet}} a {{termin}}. Meno kňaza, číslo, dátum a podpis sa pridajú k textu samy.' : 'List je sprístupnený, jeho znenie sa už nedá zmeniť.'}
          </p>
          <fieldset disabled={form.status !== 'preview'} className="grid md:grid-cols-[2fr_1fr_2fr] gap-4 disabled:opacity-60">
            <Field label="Názov"><input aria-label="Názov" type="text" value={title} onChange={(e) => setTitle(e.target.value)} className={inputCls} /></Field>
            <Field label="Dátum listu"><input aria-label="Dátum listu" type="date" value={letterDate} onChange={(e) => setLetterDate(e.target.value)} className={inputCls} /></Field>
            <Field label="Podpis"><input aria-label="Podpis" type="text" value={signedBy} onChange={(e) => setSignedBy(e.target.value)} className={inputCls} /></Field>
          </fieldset>
          {Object.entries(form.variants).map(([k, v]) => (
            <fieldset key={k} disabled={form.status !== 'preview'} className="space-y-3 disabled:opacity-60">
              <legend className="font-black text-gray-900 mb-2">{v.label}</legend>
              <div className="grid sm:grid-cols-2 gap-4">
                <Field label="Prot. č."><input aria-label={`Prot. č. – ${v.label}`} type="text" value={variants[k].ref_no} onChange={(e) => editVariant(k, { ref_no: e.target.value })} placeholder={`napr. 726/${form.year - 1}-1`} className={inputCls} /></Field>
                <Field label="Počet sv. omší"><input aria-label={`Počet sv. omší – ${v.label}`} type="number" min={1} max={366} value={variants[k].count} onChange={(e) => editVariant(k, { count: e.target.value })} className={inputCls} /></Field>
              </div>
              <Field label="List"><textarea aria-label={`List – ${v.label}`} rows={11} value={variants[k].letter} onChange={(e) => editVariant(k, { letter: e.target.value })} className={inputCls} /></Field>
              <Field label="Znenie potvrdenia"><textarea aria-label={`Znenie potvrdenia – ${v.label}`} rows={3} value={variants[k].pledge} onChange={(e) => editVariant(k, { pledge: e.target.value })} className={inputCls} /></Field>
            </fieldset>
          ))}
          <div className="flex flex-wrap items-end gap-6">
            <Field label="Termín"><input aria-label="Termín" type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} className={inputCls} /></Field>
            <label className="flex items-center gap-2 text-sm font-bold text-gray-700 py-3"><input type="checkbox" checked={askFulfilment} onChange={(e) => setAskFulfilment(e.target.checked)} className={checkboxCls} /> Žiadať aj potvrdenie, že omše boli odslúžené (koniec roka)</label>
            {form.status !== 'preview' && <label className="flex items-center gap-2 text-sm font-bold text-gray-700 py-3"><input type="checkbox" checked={closed} onChange={(e) => setClosed(e.target.checked)} className={checkboxCls} /> Uzavreté (kňazi už nemôžu potvrdzovať)</label>}
            <button type="button" disabled={pending} className={btnSecondary} onClick={() => run(() => saveForm(form.id, { deadline, closed, askFulfilment, title, letterDate, signedBy, variants }), 'Nastavenie je uložené.')}><Save size={14} /> Uložiť</button>
          </div>
          {form.status !== 'preview' && forms[0].id === form.id && (
            <div className="pt-6 border-t border-gray-100 flex flex-wrap items-center justify-between gap-4">
              <p className="text-sm text-gray-500 max-w-xl">Ďalší rok prevezme texty, počty a zoznam kňazov, funkcie a farnosti sa doplnia podľa registra. Číslo listu zadáte nové. Kňazi ho neuvidia, kým ho nesprístupníte.</p>
              <button type="button" disabled={pending} className={btnSecondary} onClick={() => run(() => createNextForm(form.id), (r) => { router.push(`/admin/tlaciva?id=${r.id}`); return null })}>
                <Plus size={14} /> Pripraviť rok {form.year + 1}
              </button>
            </div>
          )}
        </div>
      </details>
    </div>
  )
}
