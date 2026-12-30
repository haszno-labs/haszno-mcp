/** What haszno_page_inspect reads out of the content: title, slug and format. The same as in haszno-cli. */

export const FORMATS = ['html', 'markdown', 'svg'] as const
export type Format = (typeof FORMATS)[number]

/** A slug made of the title: without accents, at most 63 characters; empty when nothing usable is left. */
export function slugOf(title: string): string {
  return title.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+/, '').slice(0, 63).replace(/-+$/, '')
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—' }
const ACCENTS: Record<string, string> = { acute: '\u0301', uml: '\u0308', dblac: '\u030b' }

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name.startsWith('#')) {
      const code = /^#x/i.test(name) ? parseInt(name.slice(2), 16) : Number(name.slice(1))
      return code <= 0x10ffff ? String.fromCodePoint(code) : whole
    }
    const accented = /^([aeiou])(acute|uml|dblac)$/i.exec(name)
    if (accented) return (accented[1]! + ACCENTS[accented[2]!.toLowerCase()]!).normalize('NFC')
    return Object.hasOwn(ENTITIES, name.toLowerCase()) ? ENTITIES[name.toLowerCase()]! : whole
  })
}

/**
 * The opening tags of the page. Comments, and the text inside a script, a style or the title, hold no elements.
 * It walks once from left to right: a regular expression over unclosed tags would take minutes on 1 MB.
 */
function* openingTags(html: string): Generator<{ name: string; text: string }> {
  // ASCII only: toLowerCase makes some letters longer and would shift the positions.
  const lower = html.replace(/[A-Z]+/g, (part) => part.toLowerCase())
  const missing = new Set<string>()
  for (let at = html.indexOf('<'); at !== -1; at = html.indexOf('<', at)) {
    if (html.startsWith('<!--', at)) {
      const empty = /^<!--(?:-?>)/.exec(html.slice(at, at + 6))?.[0]
      if (empty) { at += empty.length; continue }
      const close = html.indexOf('-->', at + 4)
      if (close === -1) return
      at = close + 3
      continue
    }
    const name = /^[a-z][a-z0-9-]*/.exec(lower.slice(at + 1, at + 40))?.[0]
    if (!name) { at++; continue }
    let end = at + 1 + name.length
    while (end < html.length && html[end] !== '>') {
      if (html[end++] !== '=') continue
      while (/\s/.test(html[end] ?? '')) end++
      const quote = html[end]
      if (quote === '"' || quote === "'") {
        const close = html.indexOf(quote, end + 1)
        end = close === -1 ? html.length : close + 1
      } else while (end < html.length && !/[\s>]/.test(html[end]!)) end++
    }
    if (end >= html.length) return
    at = end + 1
    let text = ''
    if ((name === 'script' || name === 'style' || name === 'title') && !missing.has(name)) {
      let close = lower.indexOf(`</${name}`, at)
      // </scripts> does not end a script.
      while (close !== -1 && !/[\s/>]/.test(lower[close + name.length + 2] ?? '>')) close = lower.indexOf(`</${name}`, close + 2)
      if (close === -1) missing.add(name)
      else { text = html.slice(at, close); at = close + 1 }
    }
    yield { name, text }
  }
}

export function titleOf(html: string): string {
  for (const { name, text } of openingTags(html)) if (name === 'title') return decodeEntities(text).replace(/\s+/g, ' ').trim()
  return ''
}

/** The format the file name tells; stdin and other names tell none. */
export function formatOfName(name: string): Format | undefined {
  if (/\.(md|markdown)$/i.test(name)) return 'markdown'
  if (/\.svg$/i.test(name)) return 'svg'
  return /\.html?$/i.test(name) ? 'html' : undefined
}

/** The first heading of a Markdown text, without its marks; code blocks and front matter hold none. */
export function headingOf(markdown: string): string {
  const lines = markdown.replace(/^\uFEFF/, '').split(/\r?\n/)
  let at = 0
  if (lines[0] === '---') {
    const end = lines.indexOf('---', 1)
    if (end !== -1) at = end + 1
  }
  let fence = ''
  for (; at < lines.length; at++) {
    // A title is short: a long line is cut before the patterns walk it.
    const line = lines[at]!.slice(0, 500).trimEnd()
    const mark = /^ {0,3}(```|~~~)/.exec(line)?.[1]
    if (mark) fence = fence === '' ? mark : fence === mark ? '' : fence
    if (mark || fence) continue
    let text = /^ {0,3}#{1,6}[ \t]+(.*)$/.exec(line)?.[1]
    if (text !== undefined) {
      let end = text.length
      while (text[end - 1] === '#') end--
      if (end === 0 || /\s/.test(text[end - 1]!)) text = text.slice(0, end)
    } else if (/^ {0,3}=+$/.test(lines[at + 1]?.trimEnd() ?? '')) text = line
    const plain = decodeEntities((text ?? '').replace(/\[([^\][]*)\]\([^()]*\)/g, '$1').replace(/[*`]|__/g, '')).replace(/\s+/g, ' ').trim()
    if (plain) return plain
  }
  return ''
}
