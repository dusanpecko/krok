import { slugify } from './bodies'

export interface TocItem {
  id: string
  text: string
}

/** Minimálny počet nadpisov, od ktorého sa nad článkom zobrazí obsah (rýchle odkazy). */
export const TOC_MIN_ITEMS = 4

/**
 * Doplní nadpisom h2/h3 v HTML článku kotvy (id) a vráti zoznam pre obsah.
 * Robí sa pri vykreslení – v DB sa nič nemení, takže kotvy prežijú aj úpravu v editore.
 * Prázdne nadpisy (napr. <h3></h3>) sa preskočia.
 */
export function addHeadingAnchors(html: string): { html: string; toc: TocItem[] } {
  const toc: TocItem[] = []
  const used = new Set<string>()
  const out = html.replace(/<(h[23])(\s[^>]*)?>([\s\S]*?)<\/\1>/gi, (match, tag: string, attrs: string | undefined, inner: string) => {
    const text = inner
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/\s+/g, ' ')
      .trim()
    if (!text) return match
    const existing = attrs?.match(/\sid=["']([^"']+)["']/i)?.[1]
    let id = existing ?? (slugify(text) || 'sekcia')
    if (!existing) {
      const base = id
      for (let i = 2; used.has(id); i++) id = `${base}-${i}`
    }
    used.add(id)
    toc.push({ id, text })
    return existing ? match : `<${tag}${attrs ?? ''} id="${id}">${inner}</${tag}>`
  })
  return { html: out, toc }
}
