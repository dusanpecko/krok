'use client'

import {
  LayoutDashboard,
  Users,
  Landmark,
  FolderHeart,
  Church,
  FileUp,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Settings,
  FileText,
  LogOut,
  Map,
  Globe,
  CreditCard,
  Megaphone,
  Mail,
  BookUser,
  Handshake, FolderLock, Building2, HandHeart, LifeBuoy, IdCard, ClipboardList,
  FileCheck2,
} from 'lucide-react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { useSupabase } from '@/components/providers/SupabaseProvider'
import { useUserRole } from '@/hooks/useUserRole'
import Image from 'next/image'
import { getReportNotice } from '@/app/admin/rocny-vykaz/actions'
import { DIOCESE_DASHBOARD, DIOCESE_NAV } from '@/lib/diocese/permissions'

// KROK brand farby z logomanuálu
const KROK = {
  blue: '#003DA5',       // Hlavná modrá
  lightBlue: '#0072CE',  // Svetlejšia modrá
  red: '#E4002B',        // Červená
  yellow: '#FFD100',     // Žltá
  sidebar: '#002D72',    // Tmavá modrá pre sidebar
  sidebarHover: '#003D99',
  sidebarActive: '#001A4D',
}

type NavLink = {
  href: string
  label: string
  icon: typeof LayoutDashboard
  permission?: string
  external?: boolean
  children?: { href: string; label: string; icon: typeof LayoutDashboard; permission?: string }[]
}

const REPORTS_HREF = '/admin/rocny-vykaz'

const mainLinks: NavLink[] = [
  { href: '/admin', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/', label: 'Zobraziť web', icon: Globe, external: true },
  { href: '/admin/pomoc', label: 'Pomoc', icon: LifeBuoy },
  {
    href: '#web-krok',
    label: 'Web KROK',
    icon: HandHeart,
    children: [
      { href: '/admin/darcovia', label: 'Darcovia', icon: Users, permission: 'view_donors' },
      { href: '/admin/banka', label: 'Banka', icon: Landmark, permission: 'view_bank' },
      { href: '/admin/platby', label: 'Online platby', icon: CreditCard, permission: 'view_bank' },
      { href: '/admin/granty', label: 'Granty', icon: FolderHeart, permission: 'view_grants' },
      { href: '/admin/projekty', label: 'Výzvy a projekty', icon: Megaphone, permission: 'manage_projects' },
      { href: '/admin/aktuality', label: 'Aktuality', icon: FileText, permission: 'manage_krok_web' },
      { href: '/admin/podporene-projekty', label: 'Podporené projekty', icon: FolderHeart, permission: 'manage_krok_web' },
      { href: '/admin/na-stiahnutie', label: 'Na stiahnutie', icon: FileUp, permission: 'manage_krok_web' },
      { href: '/admin/sponzori', label: 'Sponzori', icon: Handshake, permission: 'manage_krok_web' },
    ],
  },
  { href: '/admin/farnosti', label: 'Farnosti', icon: Church, permission: 'manage_parishes' },
  {
    href: '#schematizmus',
    label: 'Schematizmus',
    icon: BookUser,
    permission: 'view_clergy',
    children: [
      { href: '/admin/knazi', label: 'Register kňazov', icon: Users },
      { href: '/admin/knazi/kuria', label: 'Kúria, rady a komisie', icon: Landmark },
      { href: '/admin/knazi/celebrety', label: 'Celebrety', icon: IdCard },
    ],
  },
  { href: '/admin/knazska-zona', label: 'Kňazská zóna', icon: FolderLock, permission: 'manage_clergy_docs' },
  { href: '/admin/tlaciva', label: 'Tlačivá pre kňazov', icon: FileCheck2, permission: 'manage_clergy_forms' },
  { href: REPORTS_HREF, label: 'Ročný výkaz', icon: ClipboardList, permission: 'manage_annual_reports' },
  {
    href: '/admin/web-dieceza',
    label: 'Web diecézy',
    icon: Building2,
    // Prehľad sa pridá len vtedy, keď používateľ smie aspoň jednu sekciu
    children: DIOCESE_NAV.map(({ href, label, icon, permission }) => ({ href, label, icon, permission })),
  },
]

const settingsLinks = [
  { href: '/admin/nastavenia/dekanaty', label: 'Dekanáty', icon: Map, permission: 'manage_config' },
  { href: '/admin/emaily', label: 'E-mailové šablóny', icon: Mail, permission: 'manage_config' },
  { href: '/admin/import', label: 'Import výpisu', icon: FileUp, permission: 'import_bank' },
  { href: '/admin/roly', label: 'Správa rolí', icon: Users, permission: 'manage_roles' },
]

// Hydratačne bezpečná detekcia klienta bez setState v efekte (react-hooks/set-state-in-effect)
const subscribeNoop = () => () => {}
function useIsClient(): boolean {
  return useSyncExternalStore(subscribeNoop, () => true, () => false)
}

interface AdminSidebarProps {
  isCollapsed?: boolean
  onToggle?: () => void
  isMobile?: boolean
  /** Samostatná administrácia webu diecézy (diecézne roly, napr. Redaktor). */
  dioceseMode?: boolean
  dczaUrl?: string
}

export default function AdminSidebar({ isCollapsed = false, onToggle, isMobile = false, dioceseMode = false, dczaUrl = 'https://dcza.sk' }: AdminSidebarProps) {
  const pathname = usePathname()
  const { supabase } = useSupabase()
  const { hasPermission } = useUserRole()
  const [settingsExpanded, setSettingsExpanded] = useState(false)
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({})
  const mounted = useIsClient()

  const allowed = (perm?: string) => !perm || hasPermission(perm)

  // výkazy čakajúce na úrad; počas náhľadu odkaz vidia len určení administrátori
  const canReports = hasPermission('manage_annual_reports')
  const [reports, setReports] = useState({ visible: false, waiting: 0 })
  useEffect(() => {
    if (!canReports) return
    let active = true
    getReportNotice().then((n) => { if (active) setReports(n) }).catch(() => {})
    return () => { active = false }
  }, [canReports, pathname])
  const dioceseLinks: NavLink[] = [
    { href: '/admin', label: 'Prehľad', icon: LayoutDashboard },
    ...DIOCESE_NAV.filter((n) => allowed(n.permission)),
    { href: '/admin/pomoc', label: 'Pomoc', icon: LifeBuoy },
    { href: dczaUrl, label: 'Zobraziť web', icon: Globe, external: true },
  ]
  const visibleMainLinks = dioceseMode
    ? dioceseLinks
    : mainLinks
        .filter((link) => allowed(link.permission) && (link.href !== REPORTS_HREF || reports.visible))
        .map((link) => (link.children ? { ...link, children: link.children.filter((c) => allowed(c.permission)) } : link))
        .filter((link) => !link.children || link.children.length > 0)
        .map((link) =>
          link.href === '/admin/web-dieceza' && link.children
            ? { ...link, children: [{ href: DIOCESE_DASHBOARD.href, label: DIOCESE_DASHBOARD.label, icon: DIOCESE_DASHBOARD.icon }, ...link.children] }
            : link,
        )
  const visibleSettingsLinks = dioceseMode ? [] : settingsLinks.filter(link => !link.permission || hasPermission(link.permission))
  const hasSettingsAccess = visibleSettingsLinks.length > 0


  const isActive = (href: string, external?: boolean) => {
    if (!mounted || !pathname || external) return false
    if (href === '/admin') return pathname === '/admin'
    return pathname === href || pathname.startsWith(href + '/')
  }

  const handleLogout = async () => {
    await supabase.auth.signOut()
    window.location.href = '/'
  }

  return (
    <aside className={`
      h-screen flex flex-col shadow-xl
      transition-all duration-300 ease-in-out
      ${isCollapsed ? 'w-16' : 'w-60'}
      ${isMobile ? 'fixed z-50' : 'sticky top-0'}
    `}
    style={{ backgroundColor: KROK.sidebar }}
    >
      {/* Header – KROK logo */}
      <div className={`flex-shrink-0 border-b border-white/10 ${isCollapsed ? 'p-3' : 'p-5'}`}>
        <div className="flex items-center gap-3">
          {/* Logo */}
          {dioceseMode ? (
            <div className="flex items-center gap-2.5 min-w-0">
              <Image src="/dcza/erb-240.png" alt="Žilinská diecéza" width={36} height={36} className="w-9 h-9 object-contain shrink-0" priority />
              {!isCollapsed && (
                <div className="min-w-0 leading-tight">
                  <p className="text-sm font-bold text-white truncate">Žilinská diecéza</p>
                  <p className="text-[10px] text-blue-200/60 uppercase tracking-wider">Administrácia webu</p>
                </div>
              )}
            </div>
          ) : isCollapsed ? (
            /* Zbalený: len malá ikona loga */
            <div className="w-9 h-9 rounded-lg overflow-hidden flex items-center justify-center bg-white/10">
              <Image
                src="/logo/logo_w.webp"
                alt="KROK"
                width={55}
                height={32}
                className="object-contain"
              />
            </div>
          ) : (
            /* Rozbalený: plné biele logo */
            <Image
              src="/logo/logo_w.webp"
              alt="KROK – Pastoračný fond Žilinskej diecézy"
              width={55}
              height={32}
              priority
            />
          )}
          {onToggle && !isMobile && (
            <button onClick={onToggle} className="ml-auto p-1.5 rounded-lg hover:bg-white/10 transition-colors hidden lg:flex">
              {isCollapsed ? <ChevronRight size={14} className="text-blue-200" /> : <ChevronLeft size={14} className="text-blue-200" />}
            </button>
          )}
        </div>
      </div>

      {/* Navigation */}
      <div className="flex-1 min-h-0 flex flex-col">
        <nav className={`flex-1 overflow-y-auto ${isCollapsed ? 'p-2' : 'p-3'}`}>
          <div className="space-y-1">
            {/* Sekcia label */}
            {!isCollapsed && (
              <p className="px-3 pt-2 pb-1 text-[10px] font-semibold text-blue-300/50 uppercase tracking-widest">
                {dioceseMode ? 'Web diecézy' : 'Hlavné'}
              </p>
            )}

            {visibleMainLinks.flatMap((link) => (link.children?.length && isCollapsed ? link.children : [link])).map((link: NavLink) => {
              const Icon = link.icon
              const active = link.children?.length ? link.children.some((c) => isActive(c.href)) || isActive(link.href) : isActive(link.href, link.external)
              if (link.children?.length && !isCollapsed) {
                // rozbaľovacia skupina – otvorená, keď je aktívna niektorá podstránka
                const expanded = openGroups[link.href] ?? active
                return (
                  <div key={link.href}>
                    <button
                      type="button"
                      onClick={() => setOpenGroups((g) => ({ ...g, [link.href]: !expanded }))}
                      className={`w-full group relative flex items-center gap-2.5 rounded-lg transition-all duration-200 px-3 py-2 border ${
                        active ? 'bg-white/10 border-white/10' : 'border-transparent hover:bg-white/8 hover:border-white/5'
                      }`}
                    >
                      <div className={`flex-shrink-0 transition-colors ${active ? 'text-yellow-300' : 'text-blue-200/70 group-hover:text-white'}`}>
                        <Icon size={16} />
                      </div>
                      <span className={`flex-1 text-left text-sm font-medium ${active ? 'text-white' : 'text-blue-100/80 group-hover:text-white'}`}>{link.label}</span>
                      {expanded ? <ChevronUp size={12} className="text-blue-200/50" /> : <ChevronDown size={12} className="text-blue-200/50" />}
                    </button>
                    {expanded && (
                      <div className="ml-4 mt-1 space-y-0.5 border-l-2 border-white/10 pl-2">
                        {link.children.map((sub) => {
                          const SubIcon = sub.icon
                          // najkonkrétnejší odkaz (napr. /admin/knazi/kuria pred /admin/knazi)
                          const subActive = isActive(sub.href) && !link.children!.some((o) => o.href.length > sub.href.length && isActive(o.href))
                          return (
                            <Link
                              key={sub.href}
                              href={sub.href}
                              className={`group flex items-center gap-2 rounded-lg px-3 py-1.5 transition-all duration-200 ${
                                subActive ? 'bg-white/15 text-white' : 'text-blue-100/60 hover:bg-white/8 hover:text-white'
                              }`}
                            >
                              <SubIcon size={14} />
                              <span className="text-xs font-medium">{sub.label}</span>
                            </Link>
                          )
                        })}
                      </div>
                    )}
                  </div>
                )
              }
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  target={link.external ? "_blank" : undefined}
                  rel={link.external ? "noopener noreferrer" : undefined}
                  className={`group relative flex items-center gap-2.5 rounded-lg transition-all duration-200 ${
                    isCollapsed ? 'px-3 py-2 justify-center' : 'px-3 py-2'
                  } ${
                    active
                      ? 'bg-white/15 shadow-md border border-white/10'
                      : 'border border-transparent hover:bg-white/8 hover:border-white/5'
                  }`}
                  title={isCollapsed ? link.label : undefined}
                >
                  <div className={`flex-shrink-0 transition-colors ${active ? 'text-yellow-300' : 'text-blue-200/70 group-hover:text-white'}`}>
                    <Icon size={16} />
                  </div>
                  {!isCollapsed && (
                    <span className={`flex-1 text-sm font-medium transition-colors ${
                      active ? 'text-white' : 'text-blue-100/80 group-hover:text-white'
                    }`}>
                      {link.label}
                    </span>
                  )}
                  {link.href === REPORTS_HREF && reports.waiting > 0 && (
                    <span
                      title={`Čaká na kontrolu: ${reports.waiting}`}
                      className={`min-w-5 h-5 px-1.5 rounded-full bg-red-600 text-white text-[11px] font-bold flex items-center justify-center ${isCollapsed ? 'absolute -top-1 -right-1' : ''}`}
                    >
                      {reports.waiting}
                    </span>
                  )}
                  {active && (
                    <div className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-5 rounded-r-full"
                         style={{ backgroundColor: KROK.yellow }} />
                  )}
                  {/* Tooltip collapsed */}
                  {isCollapsed && (
                    <div className="absolute left-full ml-2 px-2 py-1 bg-gray-900 text-white text-xs rounded-md opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all whitespace-nowrap z-50">
                      {link.label}
                    </div>
                  )}
                </Link>
              )
            })}

            {/* Separator */}
            {hasSettingsAccess && <div className="my-3"><div className="h-px bg-white/10" /></div>}

            {/* Nastavenia */}
            {!isCollapsed && hasSettingsAccess && (
              <p className="px-3 pt-1 pb-1 text-[10px] font-semibold text-blue-300/50 uppercase tracking-widest">
                Nastavenia & Nástroje
              </p>
            )}
            {hasSettingsAccess && (
              <>
                <button
                  onClick={() => setSettingsExpanded(!settingsExpanded)}
                  className={`w-full group flex items-center gap-2.5 rounded-lg border border-transparent transition-all duration-200 ${
                    isCollapsed ? 'px-3 py-2 justify-center' : 'px-3 py-2'
                  } hover:bg-white/8`}
                >
                  <Settings size={16} className="text-blue-200/70" />
                  {!isCollapsed && (
                    <>
                      <span className="flex-1 text-sm font-medium text-blue-100/80 text-left">Nastavenia</span>
                      {settingsExpanded ? <ChevronUp size={12} className="text-blue-200/50" /> : <ChevronDown size={12} className="text-blue-200/50" />}
                    </>
                  )}
                </button>

                {settingsExpanded && !isCollapsed && (
                  <div className="ml-4 mt-1 space-y-0.5 border-l-2 border-white/10 pl-2">
                    {visibleSettingsLinks.map(subLink => {
                      const SubIcon = subLink.icon
                      const active = isActive(subLink.href)
                      return (
                        <Link
                          key={subLink.href}
                          href={subLink.href}
                          className={`group flex items-center gap-2 rounded-lg px-3 py-1.5 transition-all duration-200 ${
                            active ? 'bg-white/15 text-white' : 'text-blue-100/60 hover:bg-white/8 hover:text-white'
                          }`}
                        >
                          <SubIcon size={14} />
                          <span className="text-xs font-medium">{subLink.label}</span>
                        </Link>
                      )
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        </nav>

        {/* Logout */}
        <div className={`flex-shrink-0 border-t border-white/10 ${isCollapsed ? 'p-2' : 'p-3'}`}>
          <button
            onClick={handleLogout}
            className={`w-full group flex items-center gap-2.5 rounded-lg transition-all duration-200 ${
              isCollapsed ? 'px-3 py-2 justify-center' : 'px-3 py-2'
            } hover:bg-red-500/20 text-blue-200/60 hover:text-red-300`}
          >
            <LogOut size={16} />
            {!isCollapsed && <span className="text-sm font-medium">Odhlásiť sa</span>}
          </button>
        </div>
      </div>
    </aside>
  )
}
