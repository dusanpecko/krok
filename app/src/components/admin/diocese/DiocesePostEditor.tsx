'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowLeft, ExternalLink, ImagePlus, Loader2, Lock, Pin, Save, Send, Trash2, X } from 'lucide-react'
import SimpleRichTextEditor from '@/components/admin/SimpleRichTextEditor'
import { adminDeleteDiocesePost, adminLockDiocesePost, adminSaveDiocesePost, adminUnlockDiocesePost, adminUploadDioceseImage } from '@/app/admin/web-dieceza/actions'
import type { AdminDioceseCategory, AdminDiocesePost, DiocesePostInput } from '@/lib/diocese/posts-admin'
import { btnPrimary, btnSecondary, cardCls, checkboxCls, Field, inputCls, Notice } from '@/components/admin/projects/ui'

type Msg = { kind: 'success' | 'error' | 'info'; text: string } | null

const toLocal = (iso: string | null | undefined) => {
  const d = iso ? new Date(iso) : new Date()
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

type LockState =
  | { state: 'loading' }
  | { state: 'mine' }
  | { state: 'other'; holder: string; since: string | null } // drží ho niekto iný – len na čítanie
  | { state: 'lost'; holder: string } // počas úpravy ho prevzal niekto iný

const LOCK_REFRESH_MS = 30_000
const fmtTime = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('sk-SK', { hour: '2-digit', minute: '2-digit' }) : '')
// odložené uvoľnenie zámku: po uložení sa editor znova pripojí (key) – nové pripojenie uvoľnenie zruší
const pendingUnlock = new Map<string, ReturnType<typeof setTimeout>>()

/**
 * Zámok úprav (079): kým článok upravuje jeden, druhý ho vidí len na čítanie s menom toho, kto ho drží.
 * Zámok sa obnovuje každých 30 s; po zatvorení karty vyprší do 90 s.
 */
function usePostLock(postId: string | undefined, onFreed: () => void) {
  const [lock, setLock] = useState<LockState>(postId ? { state: 'loading' } : { state: 'mine' })
  const onFreedRef = useRef(onFreed)
  useEffect(() => {
    onFreedRef.current = onFreed
  })

  useEffect(() => {
    if (!postId) return
    const pending = pendingUnlock.get(postId)
    if (pending) {
      clearTimeout(pending)
      pendingUnlock.delete(postId)
    }
    let alive = true
    let wasOther = false
    const tick = async () => {
      const res = await adminLockDiocesePost(postId).catch(() => null)
      if (!alive || !res) return
      if (res.ok) {
        // článok sa uvoľnil – načítať jeho aktuálnu verziu (mohol sa medzitým zmeniť)
        setLock({ state: 'mine' })
        if (wasOther) {
          wasOther = false
          onFreedRef.current()
        }
      } else {
        setLock((prev) => (prev.state === 'mine' || prev.state === 'lost' ? { state: 'lost', holder: res.holder } : { state: 'other', holder: res.holder, since: res.since }))
        wasOther = true
      }
    }
    void tick()
    const iv = setInterval(tick, LOCK_REFRESH_MS)
    return () => {
      alive = false
      clearInterval(iv)
      pendingUnlock.set(postId, setTimeout(() => {
        pendingUnlock.delete(postId)
        void adminUnlockDiocesePost(postId).catch(() => {})
      }, 1500))
    }
  }, [postId])

  const takeOver = async () => {
    if (!postId) return
    const res = await adminLockDiocesePost(postId, true)
    if (!res.ok) return
    setLock({ state: 'mine' })
    onFreedRef.current()
  }
  return { lock, takeOver }
}

/** Editor článku webu diecézy. */
export default function DiocesePostEditor({ post, categories }: { post: AdminDiocesePost | null; categories: AdminDioceseCategory[] }) {
  const router = useRouter()
  const [form, setForm] = useState<DiocesePostInput>(
    post
      ? { id: post.id, title: post.title, excerpt: post.excerpt ?? '', content: post.content ?? '', image_url: post.image_url, published: post.published, published_at: post.published_at, pinned: post.pinned, category_ids: post.category_ids }
      : { title: '', excerpt: '', content: '', image_url: null, published: false, published_at: null, pinned: false, category_ids: [] }
  )
  const [msg, setMsg] = useState<Msg>(null)
  const [pending, start] = useTransition()
  const [uploading, setUploading] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const set = <K extends keyof DiocesePostInput>(k: K, v: DiocesePostInput[K]) => setForm((f) => ({ ...f, [k]: v }))
  const { lock, takeOver } = usePostLock(post?.id, () => router.refresh())
  // pri strate zámku necháme text označiteľný (skopírovať si ho); uloženie server odmietne
  const editable = lock.state === 'mine' || lock.state === 'lost'
  // verzia, z ktorej editor vychádza – server odmietne uloženie, ak ju medzitým niekto zmenil
  const versionRef = useRef(post?.updated_at ?? null)

  const save = (published: boolean) =>
    start(async () => {
      const res = await adminSaveDiocesePost({ ...form, published, expected_updated_at: versionRef.current })
      if (!res.success) return setMsg({ kind: 'error', text: res.error })
      versionRef.current = res.updated_at
      if (!post) return router.replace(`/admin/web-dieceza/aktuality/${res.id}`)
      setForm((f) => ({ ...f, published }))
      setMsg({ kind: 'success', text: published ? 'Uložené a zverejnené na dcza.sk.' : 'Uložené ako koncept.' })
      router.refresh()
    })

  const uploadCover = async (file: File) => {
    setUploading(true)
    const fd = new FormData()
    fd.append('file', file)
    const res = await adminUploadDioceseImage(fd)
    setUploading(false)
    if (!res.url) return setMsg({ kind: 'error', text: res.error ?? 'Nahratie zlyhalo.' })
    set('image_url', res.url)
  }

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <Link href="/admin/web-dieceza/aktuality" className="inline-flex items-center gap-2 text-sm font-bold text-gray-500 hover:text-blue-600">
        <ArrowLeft size={16} /> Aktuality webu diecézy
      </Link>
      <div className={`${cardCls} space-y-5`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h1 className="text-2xl font-black text-gray-900">{post ? 'Upraviť článok' : 'Nový článok'}</h1>
          <div className="flex items-center gap-2">
            {post?.published && (
              <a href={`/aktuality/${post.slug}`} target="_blank" rel="noopener noreferrer" className={btnSecondary} title="Na test.mojkrok.sk najprv prepnite web cez /web/dieceza">
                <ExternalLink size={14} /> Zobraziť na webe
              </a>
            )}
            <span className={`px-3 py-1.5 rounded-xl text-xs font-black ${form.published ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-500'}`}>{form.published ? 'Zverejnené' : 'Koncept'}</span>
          </div>
        </div>
        {lock.state === 'loading' && <Notice kind="info">Overujem, či článok práve neupravuje niekto iný…</Notice>}
        {lock.state === 'other' && (
          <div className="flex flex-wrap items-center gap-3 p-4 rounded-2xl bg-amber-50 border border-amber-200 text-sm text-amber-900">
            <Lock size={18} className="shrink-0 text-amber-600" />
            <p className="flex-1 min-w-[240px]">
              Článok práve upravuje <b>{lock.holder}</b>{lock.since ? ` (od ${fmtTime(lock.since)})` : ''}. Môžete si ho len prezerať – na úpravu sa otvorí sám, keď ho uvoľní.
            </p>
            <button
              type="button"
              onClick={() => confirm(`${lock.holder} môže mať neuložené zmeny. Ak prevezmete úpravu, jeho uloženie sa odmietne. Prevziať?`) && void takeOver()}
              className={btnSecondary}
            >
              Prevziať úpravu
            </button>
          </div>
        )}
        {lock.state === 'lost' && (
          <Notice kind="error">
            Úpravu článku prevzal(a) {lock.holder}. Vaše zmeny sa už nedajú uložiť – ak ste niečo písali, skopírujte si text a obnovte stránku.
          </Notice>
        )}
        {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}

        <div inert={!editable} className={`space-y-5 ${editable ? '' : 'opacity-60'}`}>

        <Field label="Nadpis">
          <input value={form.title} onChange={(e) => set('title', e.target.value)} className={inputCls} maxLength={300} />
        </Field>
        <Field label="Perex (krátky úvod)" hint="Zobrazí sa v zozname, na úvode a vo vyhľadávačoch. Ak ho nevyplníte, vezme sa začiatok textu.">
          <textarea rows={2} value={form.excerpt ?? ''} onChange={(e) => set('excerpt', e.target.value)} className={inputCls} maxLength={500} />
        </Field>

        <div className="grid md:grid-cols-[240px_1fr] gap-6">
          <div>
            <p className="text-xs font-bold text-gray-400 uppercase tracking-wider px-1 mb-1.5">Titulný obrázok</p>
            <div className="aspect-[16/10] rounded-xl bg-gray-100 overflow-hidden flex items-center justify-center">
              {form.image_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={form.image_url} alt="" className="w-full h-full object-cover" />
              ) : (
                <ImagePlus size={26} className="text-gray-300" />
              )}
            </div>
            <div className="flex gap-2 mt-2">
              <button type="button" disabled={uploading} onClick={() => fileRef.current?.click()} className={`${btnSecondary} flex-1`}>
                {uploading ? <Loader2 size={14} className="animate-spin" /> : <ImagePlus size={14} />} {form.image_url ? 'Zmeniť' : 'Nahrať'}
              </button>
              {form.image_url && (
                <button type="button" onClick={() => set('image_url', null)} className={btnSecondary} title="Odstrániť obrázok">
                  <X size={14} />
                </button>
              )}
            </div>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (f) void uploadCover(f)
              }}
            />
          </div>
          <div className="space-y-4">
            <div>
              <p className="text-xs font-bold text-gray-400 uppercase tracking-wider px-1 mb-1.5">Kategórie</p>
              <div className="flex flex-wrap gap-2">
                {categories.map((c) => {
                  const on = form.category_ids.includes(c.id)
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => set('category_ids', on ? form.category_ids.filter((x) => x !== c.id) : [...form.category_ids, c.id])}
                      className={`px-3 py-1.5 rounded-full text-xs font-bold border cursor-pointer ${on ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-gray-600 border-gray-200 hover:border-blue-300'}`}
                    >
                      {c.name}
                    </button>
                  )
                })}
              </div>
            </div>
            <div className="grid sm:grid-cols-2 gap-4">
              <Field label="Dátum zverejnenia" hint="Podľa neho sa článok radí; budúci dátum = zobrazí sa až vtedy.">
                <input type="datetime-local" value={toLocal(form.published_at)} onChange={(e) => set('published_at', e.target.value ? new Date(e.target.value).toISOString() : null)} className={inputCls} />
              </Field>
              <label className="flex items-center gap-2 text-sm font-bold text-gray-700 cursor-pointer self-end pb-3">
                <input type="checkbox" checked={!!form.pinned} onChange={(e) => set('pinned', e.target.checked)} className={checkboxCls} />
                <Pin size={14} className="text-amber-500" /> Pripnúť navrch
              </label>
            </div>
          </div>
        </div>

        <SimpleRichTextEditor label="Text článku" value={form.content ?? ''} onChange={(v) => set('content', v)} minHeight="360px" uploader={adminUploadDioceseImage} />

        <div className="flex flex-wrap gap-2 pt-2">
          <button type="button" onClick={() => save(true)} disabled={pending || uploading} className={btnPrimary}>
            {pending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} {form.published ? 'Uložiť' : 'Zverejniť'}
          </button>
          <button type="button" onClick={() => save(false)} disabled={pending || uploading} className={btnSecondary}>
            <Save size={14} /> {form.published ? 'Stiahnuť do konceptu' : 'Uložiť koncept'}
          </button>
          {post && (
            <button
              type="button"
              disabled={pending}
              onClick={() =>
                confirm(`Naozaj zmazať „${post.title}“?`) &&
                start(async () => {
                  const res = await adminDeleteDiocesePost(post.id)
                  if (!res.success) return setMsg({ kind: 'error', text: res.error })
                  router.replace('/admin/web-dieceza/aktuality')
                })
              }
              className={`${btnSecondary} ml-auto hover:!border-red-300 hover:!bg-red-50 hover:!text-red-700`}
            >
              <Trash2 size={14} /> Zmazať
            </button>
          )}
        </div>
        </div>
      </div>
    </div>
  )
}
