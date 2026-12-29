'use server'

import { revalidatePath } from 'next/cache'
import { requireAnyPermission, requirePermission } from '@/lib/auth'
import { DIOCESE_PERM } from '@/lib/diocese/permissions'
import { dioceseDb } from '@/lib/diocese/public'
import { listIssues, saveIssue, storeCover, syncFromZachej, type MagazineInput, type MagazineRow } from '@/lib/diocese/magazine'
import { generateSlug } from '@/lib/slug'
import {
  acquirePostLock, getAdminPost, isLockedByOther, listAdminCategories, listAdminPosts, lockHolderName, releasePostLock, storePostImage, writePost,
  type PostLockResult,
  type AdminDioceseCategory, type AdminDiocesePost, type DiocesePostInput,
} from '@/lib/diocese/posts-admin'
import { listDocuments, syncKbsDocuments, type DioceseDocument } from '@/lib/diocese/documents'
import { uploadBuffer } from '@/lib/storage'
import { addDiocesePhoto, deleteDioceseAlbum, deleteDiocesePhoto, loadDioceseGallery, updateDiocesePhotos, writeDioceseAlbum } from '@/lib/diocese/gallery'
import type { AlbumInput, GalleryOverview, GalleryPhoto } from '@/lib/parishes/gallery'
import { loadAwardsAdmin, moveAward, writeAward, type AwardInput, type AwardsAdminData } from '@/lib/diocese/awards'
import { deleteContactSection, loadContactsAdmin, moveContactSection, writeContactSection, type ContactSectionInput, type ContactsAdminData } from '@/lib/diocese/contacts'

/** Web diecézy dcza.sk – správa kúriou (§ 20, D3). Zatiaľ časopis. */

const PERM = 'manage_diocese_web'
/** Články (aktuality) – smie aj Redaktor; kategórie a zvyšok webu len PERM. */
const POSTS_PERM = DIOCESE_PERM.posts
type Result<T = object> = ({ success: true } & T) | { success: false; error: string }
const fail = (err: unknown) => ({ success: false as const, error: err instanceof Error ? err.message : 'Neznáma chyba' })

function revalidateMagazine() {
  revalidatePath('/admin/web-dieceza/casopis')
  revalidatePath('/dcza', 'layout')
}

export async function adminListMagazine(): Promise<MagazineRow[]> {
  await requirePermission(DIOCESE_PERM.magazine)
  return listIssues(dioceseDb())
}

export async function adminSaveMagazine(id: string | null, input: MagazineInput): Promise<Result<{ id: string }>> {
  try {
    await requirePermission(DIOCESE_PERM.magazine)
    const res = await saveIssue(dioceseDb(), id, input)
    if (res.success) revalidateMagazine()
    return res
  } catch (err) {
    return fail(err)
  }
}

export async function adminDeleteMagazine(id: string): Promise<Result> {
  try {
    await requirePermission(DIOCESE_PERM.magazine)
    const { error } = await dioceseDb().from('diocese_magazine_issues').delete().eq('id', id)
    if (error) return { success: false, error: 'Zmazanie zlyhalo.' }
    revalidateMagazine()
    return { success: true }
  } catch (err) {
    return fail(err)
  }
}

/** Nahratie obálky (JPG/PNG/WebP) → WebP na B2. */
export async function adminUploadMagazineCover(formData: FormData): Promise<Result<{ url: string }>> {
  try {
    await requirePermission(DIOCESE_PERM.magazine)
    const file = formData.get('file')
    if (!(file instanceof File) || !file.type.startsWith('image/')) return { success: false, error: 'Vyberte obrázok obálky.' }
    if (file.size > 15 * 1024 * 1024) return { success: false, error: 'Obrázok je väčší ako 15 MB.' }
    const url = await storeCover(Buffer.from(await file.arrayBuffer()))
    return url ? { success: true, url } : { success: false, error: 'Nahratie zlyhalo.' }
  } catch (err) {
    return fail(err)
  }
}

export async function adminSyncMagazine(): Promise<Result<{ added: string[]; updated: string[]; errors: string[] }>> {
  try {
    await requirePermission(DIOCESE_PERM.magazine)
    const res = await syncFromZachej(dioceseDb())
    revalidateMagazine()
    return { success: true, ...res }
  } catch (err) {
    return fail(err)
  }
}

// ------------------------------------------------------------ aktuality diecézy (D3)


function revalidateNews(slug?: string) {
  revalidatePath('/admin/web-dieceza/aktuality')
  revalidatePath('/dcza', 'layout')
  if (slug) revalidatePath(`/dcza/aktuality/${slug}`)
}

export async function adminListDiocesePosts(): Promise<{ posts: AdminDiocesePost[]; categories: AdminDioceseCategory[] }> {
  const { user } = await requirePermission(POSTS_PERM)
  const db = dioceseDb()
  const [posts, categories] = await Promise.all([listAdminPosts(db), listAdminCategories(db)])
  // kto čo práve upravuje (iní ako ja) – odznak v zozname
  const holders = [...new Set(posts.filter((p) => isLockedByOther(p, user.id)).map((p) => p.locked_by!))]
  const names = new Map(await Promise.all(holders.map(async (h) => [h, await lockHolderName(db, h)] as const)))
  return { posts: posts.map((p) => ({ ...p, lock_holder: isLockedByOther(p, user.id) ? names.get(p.locked_by!) ?? null : null })), categories }
}

export interface DioceseDashboardPost { id: string; title: string; published: boolean; published_at: string; updated_at: string; mine: boolean }
export interface DioceseDashboardData {
  published: number
  drafts: number
  thisMonth: number
  mine: number
  recent: DioceseDashboardPost[]
  myDrafts: DioceseDashboardPost[]
}

/** Prehľad pre dashboard webu diecézy (/admin na dcza.sk, rola Redaktor). */
export async function adminDioceseDashboard(): Promise<DioceseDashboardData> {
  const { user } = await requirePermission(POSTS_PERM)
  const db = dioceseDb()
  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString()
  const count = (q: PromiseLike<{ count: number | null }>) => Promise.resolve(q).then((r) => r.count ?? 0)
  const head = () => db.from('diocese_posts').select('id', { count: 'exact', head: true })
  const cols = 'id, title, published, published_at, updated_at, created_by, updated_by'
  type R = { id: string; title: string; published: boolean; published_at: string; updated_at: string; created_by: string | null; updated_by: string | null }
  const toItem = (r: R): DioceseDashboardPost => ({ id: r.id, title: r.title, published: r.published, published_at: r.published_at, updated_at: r.updated_at, mine: r.created_by === user.id })
  const [published, drafts, thisMonth, mine, recent, myDrafts] = await Promise.all([
    count(head().eq('published', true)),
    count(head().eq('published', false)),
    count(head().eq('published', true).gte('published_at', monthStart)),
    count(head().eq('created_by', user.id)),
    db.from('diocese_posts').select(cols).order('updated_at', { ascending: false }).limit(10),
    db.from('diocese_posts').select(cols).eq('published', false).or(`created_by.eq.${user.id},updated_by.eq.${user.id}`).order('updated_at', { ascending: false }).limit(10),
  ])
  return {
    published, drafts, thisMonth, mine,
    recent: ((recent.data ?? []) as R[]).map(toItem),
    myDrafts: ((myDrafts.data ?? []) as R[]).map(toItem),
  }
}

export async function adminGetDiocesePost(id: string): Promise<AdminDiocesePost | null> {
  await requirePermission(POSTS_PERM)
  return /^[0-9a-f-]{36}$/i.test(id) ? getAdminPost(dioceseDb(), id) : null
}

export async function adminSaveDiocesePost(input: DiocesePostInput): Promise<Result<{ id: string; slug: string; updated_at: string }>> {
  try {
    const { user } = await requirePermission(POSTS_PERM)
    const res = await writePost(dioceseDb(), user.id, input)
    if (res.success) revalidateNews(res.slug)
    return res
  } catch (err) {
    return fail(err)
  }
}

/** Zámok úprav článku (079): získať/obnoviť pri otvorení editora a každých 30 s; force = prevziať. */
export async function adminLockDiocesePost(id: string, force = false): Promise<PostLockResult> {
  const { user } = await requirePermission(POSTS_PERM)
  return acquirePostLock(dioceseDb(), id, user.id, force)
}

export async function adminUnlockDiocesePost(id: string): Promise<void> {
  const { user } = await requirePermission(POSTS_PERM)
  await releasePostLock(dioceseDb(), id, user.id)
}

export async function adminDeleteDiocesePost(id: string): Promise<Result> {
  try {
    const { user } = await requirePermission(POSTS_PERM)
    const db = dioceseDb()
    const { data } = await db.from('diocese_posts').select('slug, locked_by, locked_at').eq('id', id).maybeSingle()
    if (data && isLockedByOther(data, user.id)) return { success: false, error: `Článok práve upravuje ${await lockHolderName(db, data.locked_by!)} – nedá sa zmazať.` }
    const { error } = await db.from('diocese_posts').delete().eq('id', id)
    if (error) return { success: false, error: 'Zmazanie zlyhalo.' }
    // stará adresa (import) už nemá kam viesť – presmerovanie na zoznam
    if (data?.slug) await db.from('diocese_redirects').update({ to_path: '/aktuality' }).eq('to_path', `/aktuality/${data.slug}`)
    revalidateNews()
    return { success: true }
  } catch (err) {
    return fail(err)
  }
}

/** Obrázok pre článok (titulný alebo v texte editora) alebo ocenenie. */
export async function adminUploadDioceseImage(formData: FormData): Promise<{ url?: string; error?: string }> {
  try {
    await requireAnyPermission([POSTS_PERM, DIOCESE_PERM.awards])
    const file = formData.get('file') ?? formData.get('image')
    if (!(file instanceof File) || !file.type.startsWith('image/')) return { error: 'Vyberte obrázok.' }
    if (file.size > 15 * 1024 * 1024) return { error: 'Obrázok je väčší ako 15 MB.' }
    const url = await storePostImage(Buffer.from(await file.arrayBuffer()))
    return url ? { url } : { error: 'Nahratie zlyhalo.' }
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Nahratie zlyhalo.' }
  }
}

export async function adminSaveDioceseCategory(input: { id?: string; name: string; description?: string | null; is_visible: boolean }): Promise<Result> {
  try {
    await requirePermission(PERM)
    const db = dioceseDb()
    const name = input.name?.trim()
    if (!name) return { success: false, error: 'Zadajte názov kategórie.' }
    const row = { name: name.slice(0, 80), description: input.description?.trim() || null, is_visible: input.is_visible }
    if (input.id) {
      const { error } = await db.from('diocese_post_categories').update(row).eq('id', input.id)
      if (error) return { success: false, error: 'Uloženie zlyhalo.' }
    } else {
      const base = generateSlug(name).slice(0, 60) || 'kategoria'
      const { data: same } = await db.from('diocese_post_categories').select('slug').like('slug', `${base}%`)
      if (base === 'krok') return { success: false, error: 'Názov „krok“ je vyhradený pre aktuality Kroku.' }
      const { data: last } = await db.from('diocese_post_categories').select('sort_order').order('sort_order', { ascending: false }).limit(1).maybeSingle()
      const { error } = await db.from('diocese_post_categories').insert({ ...row, slug: same?.length ? `${base}-${same.length + 1}` : base, sort_order: (last?.sort_order ?? 0) + 10 })
      if (error) return { success: false, error: 'Kategóriu sa nepodarilo založiť.' }
    }
    revalidateNews()
    return { success: true }
  } catch (err) {
    return fail(err)
  }
}

export async function adminMoveDioceseCategory(id: string, dir: -1 | 1): Promise<Result> {
  try {
    await requirePermission(PERM)
    const db = dioceseDb()
    const { data } = await db.from('diocese_post_categories').select('id').order('sort_order')
    const ids = (data ?? []).map((x) => x.id as string)
    const i = ids.indexOf(id)
    const j = i + dir
    if (i < 0 || j < 0 || j >= ids.length) return { success: true }
    ;[ids[i], ids[j]] = [ids[j], ids[i]]
    for (const [k, cid] of ids.entries()) await db.from('diocese_post_categories').update({ sort_order: (k + 1) * 10 }).eq('id', cid)
    revalidateNews()
    return { success: true }
  } catch (err) {
    return fail(err)
  }
}

export async function adminDeleteDioceseCategory(id: string): Promise<Result> {
  try {
    await requirePermission(PERM)
    const db = dioceseDb()
    const { count } = await db.from('diocese_post_category_links').select('post_id', { count: 'exact', head: true }).eq('category_id', id)
    if (count) return { success: false, error: 'Kategória obsahuje články – presuňte ich alebo kategóriu len skryte.' }
    const { error } = await db.from('diocese_post_categories').delete().eq('id', id)
    if (error) return { success: false, error: 'Zmazanie zlyhalo.' }
    revalidateNews()
    return { success: true }
  } catch (err) {
    return fail(err)
  }
}

export async function adminListDioceseCategories(): Promise<AdminDioceseCategory[]> {
  await requirePermission(POSTS_PERM)
  return listAdminCategories(dioceseDb())
}

// ------------------------------------------------------------ dokumenty (O77)


function revalidateDocs() {
  revalidatePath('/admin/web-dieceza/dokumenty')
  revalidatePath('/dcza', 'layout')
}

export async function adminListDocuments(section = 'dokumenty-papezov'): Promise<DioceseDocument[]> {
  await requirePermission(PERM)
  return listDocuments(dioceseDb(), section, { all: true })
}

export async function adminSyncKbs(section = 'dokumenty-papezov'): Promise<Result<{ added: number; updated: number; errors: string[] }>> {
  try {
    await requirePermission(PERM)
    const res = await syncKbsDocuments(dioceseDb(), section)
    revalidateDocs()
    return { success: true, added: res.added, updated: res.updated, errors: res.errors }
  } catch (err) {
    return fail(err)
  }
}

export async function adminSaveDocument(input: {
  id?: string
  section: string
  group_label?: string | null
  title: string
  description?: string | null
  url: string
  file_name?: string | null
  issued_on?: string | null
  published: boolean
}): Promise<Result> {
  try {
    const { user } = await requirePermission(PERM)
    const db = dioceseDb()
    const title = input.title?.trim()
    if (!title) return { success: false, error: 'Zadajte názov dokumentu.' }
    if (!/^https:\/\/\S+$/.test(input.url?.trim() ?? '')) return { success: false, error: 'Nahrajte súbor alebo zadajte odkaz (https://…).' }
    const row = {
      section: input.section,
      group_label: input.group_label?.trim() || null,
      title: title.slice(0, 300),
      description: input.description?.trim().slice(0, 500) || null,
      url: input.url.trim(),
      file_name: input.file_name || null,
      issued_on: input.issued_on && /^\d{4}-\d{2}-\d{2}$/.test(input.issued_on) ? input.issued_on : null,
      published: input.published,
      updated_at: new Date().toISOString(),
    }
    if (input.id) {
      const { data: d } = await db.from('diocese_documents').select('source').eq('id', input.id).maybeSingle()
      if (!d) return { success: false, error: 'Dokument sa nenašiel.' }
      // dokument z kbs.sk: meniť sa dá len zverejnenie (ostatné prepíše synchronizácia)
      const patch = d.source === 'kbs' ? { published: row.published, updated_at: row.updated_at } : row
      const { error } = await db.from('diocese_documents').update(patch).eq('id', input.id)
      if (error) return { success: false, error: 'Uloženie zlyhalo.' }
    } else {
      // vlastný dokument je v skupine pred dokumentmi z kbs.sk
      const { error } = await db.from('diocese_documents').insert({ ...row, source: 'krok', sort_order: 0, created_by: user.id })
      if (error) return { success: false, error: 'Dokument sa nepodarilo pridať.' }
    }
    revalidateDocs()
    return { success: true }
  } catch (err) {
    return fail(err)
  }
}

export async function adminDeleteDocument(id: string): Promise<Result> {
  try {
    await requirePermission(PERM)
    const db = dioceseDb()
    const { data: d } = await db.from('diocese_documents').select('source').eq('id', id).maybeSingle()
    if (d?.source === 'kbs') return { success: false, error: 'Dokument z kbs.sk sa nemaže (vrátil by sa pri synchronizácii) – skryte ho.' }
    const { error } = await db.from('diocese_documents').delete().eq('id', id)
    if (error) return { success: false, error: 'Zmazanie zlyhalo.' }
    revalidateDocs()
    return { success: true }
  } catch (err) {
    return fail(err)
  }
}

/** Súbor dokumentu (PDF, Word…) – verejný, do 4 MB (väčší vložte ako odkaz). */
export async function adminUploadDocumentFile(formData: FormData): Promise<Result<{ url: string; name: string }>> {
  try {
    await requirePermission(PERM)
    const file = formData.get('file')
    if (!(file instanceof File)) return { success: false, error: 'Vyberte súbor.' }
    if (file.size > 4 * 1024 * 1024) return { success: false, error: 'Súbor je väčší ako 4 MB – nahrajte ho inde a vložte odkaz.' }
    const ext = (file.name.split('.').pop() ?? '').toLowerCase()
    if (!['pdf', 'doc', 'docx', 'odt', 'rtf', 'xls', 'xlsx'].includes(ext)) return { success: false, error: 'Povolené sú PDF, Word a Excel.' }
    const up = await uploadBuffer(Buffer.from(await file.arrayBuffer()), file.type || 'application/octet-stream', 'dcza/dokumenty', ext)
    if (!up) return { success: false, error: 'Nahratie zlyhalo.' }
    return { success: true, url: up.url, name: file.name }
  } catch (err) {
    return fail(err)
  }
}

// ------------------------------------------------------------ fotogaléria diecézy (O75)


// prvý parameter (scope) je kvôli spoločnému komponentu s galériou farností – tu sa nepoužíva
function revalidateGallery() {
  revalidatePath('/dcza', 'layout')
}

export async function adminDioceseGalleryLoad(_scope: string): Promise<GalleryOverview> {
  await requirePermission(DIOCESE_PERM.gallery)
  return loadDioceseGallery(dioceseDb())
}

export async function adminDioceseGallerySaveAlbum(_scope: string, albumId: string | null, input: AlbumInput): Promise<Result<{ id: string }>> {
  try {
    const { user } = await requirePermission(DIOCESE_PERM.gallery)
    const res = await writeDioceseAlbum(dioceseDb(), albumId, input, user.id)
    if (res.success) revalidateGallery()
    return res
  } catch (err) {
    return fail(err)
  }
}

export async function adminDioceseGalleryUpload(_scope: string, albumId: string, formData: FormData): Promise<Result<{ photo: GalleryPhoto }>> {
  try {
    const { user } = await requirePermission(DIOCESE_PERM.gallery)
    const file = formData.get('file')
    if (!(file instanceof File)) return { success: false, error: 'Chýba súbor.' }
    const res = await addDiocesePhoto(dioceseDb(), albumId, file, user.id)
    if (res.success) revalidateGallery()
    return res
  } catch (err) {
    return fail(err)
  }
}

export async function adminDioceseGalleryUpdatePhotos(_scope: string, albumId: string, input: { order?: string[]; captions?: Record<string, string>; coverId?: string | null }): Promise<Result> {
  try {
    await requirePermission(DIOCESE_PERM.gallery)
    const res = await updateDiocesePhotos(dioceseDb(), albumId, input)
    if (res.success) revalidateGallery()
    return res
  } catch (err) {
    return fail(err)
  }
}

export async function adminDioceseGalleryDeletePhoto(_scope: string, photoId: string): Promise<Result> {
  try {
    await requirePermission(DIOCESE_PERM.gallery)
    const res = await deleteDiocesePhoto(dioceseDb(), photoId)
    if (res.success) revalidateGallery()
    return res
  } catch (err) {
    return fail(err)
  }
}

export async function adminDioceseGalleryDeleteAlbum(_scope: string, albumId: string): Promise<Result> {
  try {
    await requirePermission(DIOCESE_PERM.gallery)
    const res = await deleteDioceseAlbum(dioceseDb(), albumId)
    if (res.success) revalidateGallery()
    return res
  } catch (err) {
    return fail(err)
  }
}

// ------------------------------------------------------------ ocenenia (063)

function revalidateAwards() {
  revalidatePath('/admin/web-dieceza/ocenenia')
  revalidatePath('/dcza', 'layout')
}

export async function adminLoadAwards(): Promise<AwardsAdminData> {
  await requirePermission(DIOCESE_PERM.awards)
  return loadAwardsAdmin(dioceseDb())
}

export async function adminSaveAward(id: string | null, input: AwardInput): Promise<Result<{ id: string }>> {
  try {
    await requirePermission(DIOCESE_PERM.awards)
    const res = await writeAward(dioceseDb(), id, input)
    if (res.success) revalidateAwards()
    return res
  } catch (err) {
    return fail(err)
  }
}

export async function adminMoveAward(id: string, dir: -1 | 1): Promise<Result> {
  try {
    await requirePermission(DIOCESE_PERM.awards)
    const res = await moveAward(dioceseDb(), id, dir)
    if (res.success) revalidateAwards()
    return res
  } catch (err) {
    return fail(err)
  }
}

export async function adminDeleteAward(id: string): Promise<Result> {
  try {
    await requirePermission(DIOCESE_PERM.awards)
    const { error } = await dioceseDb().from('diocese_awards').delete().eq('id', id)
    if (error) return { success: false, error: 'Zmazanie zlyhalo.' }
    revalidateAwards()
    return { success: true }
  } catch (err) {
    return fail(err)
  }
}

// ------------------------------------------------------------ kontakty (065)

function revalidateContacts() {
  revalidatePath('/admin/web-dieceza/kontakty')
  revalidatePath('/dcza', 'layout')
}

export async function adminLoadContacts(): Promise<ContactsAdminData> {
  await requirePermission(DIOCESE_PERM.contacts)
  return loadContactsAdmin(dioceseDb())
}

export async function adminSaveContactSection(id: string | null, input: ContactSectionInput): Promise<Result<{ id: string }>> {
  try {
    const { user } = await requirePermission(DIOCESE_PERM.contacts)
    const res = await writeContactSection(dioceseDb(), id, input, user.id)
    if (res.success) revalidateContacts()
    return res
  } catch (err) {
    return fail(err)
  }
}

export async function adminMoveContactSection(id: string, dir: -1 | 1): Promise<Result> {
  try {
    const { user } = await requirePermission(DIOCESE_PERM.contacts)
    const res = await moveContactSection(dioceseDb(), id, dir, user.id)
    if (res.success) revalidateContacts()
    return res
  } catch (err) {
    return fail(err)
  }
}

export async function adminDeleteContactSection(id: string): Promise<Result> {
  try {
    const { user } = await requirePermission(DIOCESE_PERM.contacts)
    const res = await deleteContactSection(dioceseDb(), id, user.id)
    if (res.success) revalidateContacts()
    return res
  } catch (err) {
    return fail(err)
  }
}
