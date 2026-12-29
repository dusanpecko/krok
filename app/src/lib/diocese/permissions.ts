import { Award, BookOpen, CalendarCheck, Contact, FileText, Images, LayoutDashboard, type LucideIcon } from 'lucide-react'

/**
 * Oprávnenia webu diecézy dcza.sk (077, 078). Každá sekcia má vlastné oprávnenie, aby sa
 * diecézne roly (Redaktor a ďalšie) dali skladať po sekciách. manage_diocese_web = celý web
 * (aj dokumenty pápežov a kategórie článkov); kto ho má, dostal v migrácii aj všetky sekčné.
 * Bez serverových závislostí – používa ho klient (menu) aj server (akcie).
 */
export const DIOCESE_PERM = {
  web: 'manage_diocese_web',
  posts: 'edit_diocese_posts',
  magazine: 'edit_diocese_magazine',
  gallery: 'edit_diocese_gallery',
  awards: 'edit_diocese_awards',
  contacts: 'edit_diocese_contacts',
  events: 'edit_diocese_events',
} as const

export const DIOCESE_PERMISSIONS: string[] = Object.values(DIOCESE_PERM)

export interface DioceseNavItem {
  href: string
  label: string
  icon: LucideIcon
  permission: string
}

/** Sekcie administrácie webu diecézy v poradí menu. */
export const DIOCESE_NAV: DioceseNavItem[] = [
  { href: '/admin/web-dieceza/aktuality', label: 'Aktuality', icon: FileText, permission: DIOCESE_PERM.posts },
  { href: '/admin/web-dieceza/casopis', label: 'Naša Žilinská diecéza', icon: BookOpen, permission: DIOCESE_PERM.magazine },
  { href: '/admin/web-dieceza/dokumenty', label: 'Dokumenty pápežov', icon: FileText, permission: DIOCESE_PERM.web },
  { href: '/admin/web-dieceza/galeria', label: 'Galéria', icon: Images, permission: DIOCESE_PERM.gallery },
  { href: '/admin/web-dieceza/ocenenia', label: 'Ocenenia', icon: Award, permission: DIOCESE_PERM.awards },
  { href: '/admin/web-dieceza/kontakty', label: 'Kontakty', icon: Contact, permission: DIOCESE_PERM.contacts },
  { href: '/admin/web-dieceza/podujatia', label: 'Podujatia', icon: CalendarCheck, permission: DIOCESE_PERM.events },
]

/** Prehľad (dashboard) webu diecézy. */
export const DIOCESE_DASHBOARD: DioceseNavItem = { href: '/admin/web-dieceza', label: 'Prehľad', icon: LayoutDashboard, permission: '' }

/**
 * Diecézny používateľ = nie je administrátor a všetky jeho oprávnenia patria webu diecézy.
 * Takému sa zobrazí samostatná administrácia diecézy (vlastné menu, dashboard).
 */
export function isDioceseOnly(isAdmin: boolean, permissions: string[]): boolean {
  return !isAdmin && permissions.length > 0 && permissions.every((p) => DIOCESE_PERMISSIONS.includes(p))
}

export function hasAnyDiocesePermission(isAdmin: boolean, permissions: string[]): boolean {
  return isAdmin || permissions.some((p) => DIOCESE_PERMISSIONS.includes(p))
}
