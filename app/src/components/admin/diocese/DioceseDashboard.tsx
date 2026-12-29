import Link from 'next/link'
import { ArrowUpRight, CalendarCheck, ExternalLink, FilePen, FileText, Newspaper, Plus, UserPen } from 'lucide-react'
import type { DioceseNavItem } from '@/lib/diocese/permissions'
import type { DioceseDashboardData, DioceseDashboardPost } from '@/app/admin/web-dieceza/actions'
import { btnPrimary, btnSecondary, cardCls } from '@/components/admin/projects/ui'

const fmt = (iso: string) => new Date(iso).toLocaleDateString('sk-SK', { day: 'numeric', month: 'numeric', year: 'numeric' })
const editHref = (id: string) => `/admin/web-dieceza/aktuality/${id}`

/** Dashboard webu diecézy dcza.sk – sekcie podľa oprávnení; prehľad článkov len s oprávnením na články. */
export default function DioceseDashboard({ posts, sections, name, webUrl }: { posts: DioceseDashboardData | null; sections: DioceseNavItem[]; name: string | null; webUrl: string }) {
  const stats = posts
    ? [
        { label: 'Zverejnené články', value: posts.published, icon: Newspaper, cls: 'bg-blue-50 text-blue-700' },
        { label: 'Tento mesiac', value: posts.thisMonth, icon: CalendarCheck, cls: 'bg-emerald-50 text-emerald-700' },
        { label: 'Koncepty', value: posts.drafts, icon: FilePen, cls: 'bg-amber-50 text-amber-700' },
        { label: 'Moje články', value: posts.mine, icon: UserPen, cls: 'bg-violet-50 text-violet-700' },
      ]
    : []

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <div className="bg-white p-6 rounded-2xl border border-gray-100 shadow-sm flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-black uppercase tracking-widest text-gray-400">Web diecézy dcza.sk</p>
          <h1 className="text-2xl font-black text-gray-900">{name ? `Dobrý deň, ${name.split(' ')[0]}` : 'Prehľad'}</h1>
          <p className="text-sm text-gray-500 mt-1">Správa obsahu webu Žilinskej diecézy.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href={webUrl} target="_blank" rel="noopener noreferrer" className={btnSecondary}>
            <ExternalLink size={14} /> Zobraziť dcza.sk
          </a>
          {posts && (
            <Link href="/admin/web-dieceza/aktuality/novy" className={btnPrimary}>
              <Plus size={16} /> Nový článok
            </Link>
          )}
        </div>
      </div>

      {sections.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {sections.map(({ href, label, icon: Icon }) => (
            <Link key={href} href={href} className="group bg-white rounded-2xl border border-gray-100 p-4 shadow-sm hover:border-blue-200 hover:shadow-md transition-all flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-blue-50 text-blue-700 group-hover:bg-blue-600 group-hover:text-white transition-colors">
                <Icon size={18} />
              </div>
              <span className="text-sm font-bold text-gray-800 group-hover:text-blue-700">{label}</span>
            </Link>
          ))}
        </div>
      )}

      {posts && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {stats.map(({ label, value, icon: Icon, cls }) => (
              <div key={label} className="bg-white rounded-2xl border border-gray-100 p-5 shadow-sm flex items-start justify-between">
                <div>
                  <p className="text-xs font-bold text-gray-400 uppercase tracking-wider">{label}</p>
                  <p className="text-3xl font-black text-gray-900 mt-2">{value.toLocaleString('sk-SK')}</p>
                </div>
                <div className={`p-2.5 rounded-xl ${cls}`}>
                  <Icon size={20} />
                </div>
              </div>
            ))}
          </div>

          <div className="grid lg:grid-cols-3 gap-6">
            <div className={`${cardCls} lg:col-span-2`}>
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-black text-gray-900">Naposledy upravené články</h2>
                <Link href="/admin/web-dieceza/aktuality" className="text-xs font-bold text-blue-600 hover:underline inline-flex items-center gap-1">
                  Všetky články <ArrowUpRight size={12} />
                </Link>
              </div>
              <PostList posts={posts.recent} empty="Zatiaľ žiadne články." />
            </div>
            <div className={cardCls}>
              <h2 className="font-black text-gray-900 mb-4">Moje rozpísané</h2>
              <PostList posts={posts.myDrafts} empty="Nemáte žiadny rozpísaný koncept." compact />
            </div>
          </div>
        </>
      )}
    </div>
  )
}

function PostList({ posts, empty, compact = false }: { posts: DioceseDashboardPost[]; empty: string; compact?: boolean }) {
  if (posts.length === 0) {
    return (
      <div className="py-8 text-center">
        <FileText size={28} className="mx-auto text-gray-300 mb-2" />
        <p className="text-sm text-gray-400">{empty}</p>
      </div>
    )
  }
  return (
    <ul className="divide-y divide-gray-50">
      {posts.map((p) => (
        <li key={p.id}>
          <Link href={editHref(p.id)} className="flex items-center justify-between gap-3 py-2.5 group">
            <div className="min-w-0">
              <p className="text-sm font-bold text-gray-800 truncate group-hover:text-blue-700">{p.title}</p>
              <p className="text-xs text-gray-400 mt-0.5">
                {p.published ? `zverejnené ${fmt(p.published_at)}` : `upravené ${fmt(p.updated_at)}`}
                {!compact && p.mine && ' · môj'}
              </p>
            </div>
            <span className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-bold ${p.published ? 'bg-green-50 text-green-700' : 'bg-amber-50 text-amber-700'}`}>
              {p.published ? 'Zverejnený' : 'Koncept'}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  )
}
