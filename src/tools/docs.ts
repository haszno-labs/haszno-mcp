/**
 * MCP tools — developer documentation (read-only).
 *
 *   haszno_docs_search — search the pages of docs.haszno.com
 *   haszno_docs_read   — read a page, or one section of it, as Markdown
 *
 * Same names, inputs and output as the hosted server's tools, which is why they are not exported from lib.ts.
 * The source is the public site: docs-index.json and the Markdown mirrors. Requests carry no credential,
 * go to a fixed host only, and every path segment comes from the index, never from a tool argument.
 */
import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { USER_AGENT } from '../version.js'

const DOCS_ORIGIN = 'https://docs.haszno.com'
/** Longest Markdown returned by one haszno_docs_read call. */
export const MAX_READ_CHARS = 20_000
/** Largest response accepted from the docs site. */
export const MAX_DOCS_BYTES = 2_000_000
const TIMEOUT_MS = 10_000
const CACHE_MS = 10 * 60_000
const SNIPPET_CHARS = 200

const sectionSchema = z.object({ id: z.string(), title: z.string(), depth: z.number(), url: z.string() })
const pageSchema = z.object({
  slug: z.string().regex(/^[a-z0-9][a-z0-9-]*$/),
  title: z.string(),
  html: z.string(),
  sections: z.array(sectionSchema),
})
const indexSchema = z.object({ languages: z.record(z.string().regex(/^[a-z]{2}$/), z.array(pageSchema)) })

type Section = z.infer<typeof sectionSchema>
type Page = z.infer<typeof pageSchema>
/** A section of a mirror: from its heading to the next heading of the same or higher level. */
type Block = Section & { markdown: string; own: string }
type Entry = { page: Page; section?: Section; text: string }
type ToolResult = { content: Array<{ type: 'text'; text: string }>; isError?: true }

const textResult = (text: string): ToolResult => ({ content: [{ type: 'text', text }] })
const errorResult = (text: string): ToolResult => ({ ...textResult(text), isError: true })

const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
const plainText = (markdown: string) => markdown
  .replace(/^\s*(`{3,}|~{3,}).*$/gm, '')
  .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/^\s*#{1,6}\s+|^>\s?(\[![A-Z]+\])?|\*\*|`/gm, '')
  .replace(/\s+/g, ' ')
  .trim()

/**
 * Splits a Markdown mirror by its h2/h3 headings, ignoring "#" lines inside code fences. The mirrors carry
 * no heading ids, so the n-th heading is the n-th section of the index.
 */
function split(markdown: string, sections: Section[]): { intro: string; blocks: Block[] } {
  const lines = markdown.split('\n')
  const headings: Array<{ line: number; depth: number }> = []
  let fence = ''
  lines.forEach((line, i) => {
    const mark = /^\s*(`{3,}|~{3,})(.*)$/.exec(line)
    if (fence) {
      if (mark && mark[1]!.startsWith(fence) && !mark[2]!.trim()) fence = ''
    } else if (mark) fence = mark[1]!
    else {
      const h = /^(#{2,3}) /.exec(line)
      if (h) headings.push({ line: i, depth: h[1]!.length })
    }
  })
  const slice = (from: number, to?: number) => lines.slice(from, to).join('\n').trim()
  // The last page part is the generated previous/next list, not text of the last section.
  const nav = lines.lastIndexOf('Navigation:')
  const end = nav < 0 ? lines.length : nav
  const blocks = sections.flatMap((section, n) => {
    const at = headings[n]
    if (!at) return []
    const same = headings.slice(n + 1).find((h) => h.depth <= at.depth)
    return [{ ...section, markdown: slice(at.line, same?.line ?? end), own: slice(at.line + 1, headings[n + 1]?.line ?? end) }]
  })
  // Before the first heading: title, description, source and the generated section list, then the lead text.
  const intro = slice(0, headings[0]?.line ?? end).replace(/^# .*\n|^Source: .*$|^Sections:\n\n(- .*\n?)+/gm, '')
  return { intro, blocks }
}

/** GET from the docs site: no credential, no redirect, bounded in time and size. */
async function download(path: string, fetchFn: typeof fetch): Promise<string> {
  const response = await fetchFn(`${DOCS_ORIGIN}/${path}`, {
    headers: { 'User-Agent': USER_AGENT },
    credentials: 'omit',
    redirect: 'error',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  if (!response.ok) throw new Error(`HTTP ${response.status} for /${path}`)
  const chunks: Uint8Array[] = []
  let size = 0
  for await (const chunk of response.body ?? []) {
    size += chunk.byteLength
    if (size > MAX_DOCS_BYTES) throw new Error(`/${path} is larger than ${MAX_DOCS_BYTES} bytes`)
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString('utf8')
}

function createDocs(fetchFn: typeof fetch) {
  const cache = new Map<string, { at: number; text: Promise<string> }>()
  const read = (path: string) => {
    let hit = cache.get(path)
    if (!hit || Date.now() - hit.at > CACHE_MS) {
      hit = { at: Date.now(), text: download(path, fetchFn) }
      cache.set(path, hit)
      // Failures are not cached.
      hit.text.catch(() => cache.delete(path))
    }
    return hit.text
  }
  const pages = async (lang: string | undefined) => {
    const text = await read('docs-index.json')
    let index: z.infer<typeof indexSchema>
    try {
      index = indexSchema.parse(JSON.parse(text))
    } catch (e) {
      cache.delete('docs-index.json')
      throw e
    }
    const code = lang && Object.hasOwn(index.languages, lang) ? lang : 'en'
    const list = index.languages[code]
    if (!list) throw new Error(`docs-index.json has no "${code}" pages`)
    return { lang: code, list }
  }
  // Only ever called with a language and page taken from the index, so no tool argument becomes a URL.
  const load = async (lang: string, page: Page) => {
    const markdown = await read(`${lang}/${page.slug}.md`)
    return { markdown, ...split(markdown, page.sections) }
  }

  const searchable = async (lang: string | undefined) => {
    const { lang: code, list } = await pages(lang)
    const built = await Promise.all(list.map(async (page) => {
      const { intro, blocks } = await load(code, page)
      const parts: Entry[] = [
        { page, text: plainText(intro) },
        ...blocks.map((b) => ({ page, section: b as Section, text: plainText(b.own) })),
      ]
      return parts.map((e) => {
        const title = fold(e.page.title)
        const heading = e.section ? fold(e.section.title) : ''
        return { ...e, title, heading, all: `${title} ${heading} ${fold(e.text)}` }
      })
    }))
    return { lang: code, built: built.flat() }
  }

  async function search(query: string, lang: string | undefined, limit: number) {
    const { lang: code, built } = await searchable(lang)
    const typed = fold(query).split(/\s+/).filter(Boolean)
    // Lower is better: page title, section heading, text. A section must match by itself, not by its page title alone.
    const rank = (e: (typeof built)[number], words: string[]) => {
      const has = (where: string) => words.every((w) => where.includes(w))
      if (!e.section && has(e.title)) return 1
      if (e.section && has(e.heading)) return 2
      if (!has(e.all) || (e.section && !words.some((w) => e.all.slice(e.title.length).includes(w)))) return 0
      return 3
    }
    // Suffixed words (Hungarian „termékeket”) fall back to their stem, only when the typed form finds nothing.
    for (let drop = 0; typed.length && drop <= 3; drop++) {
      const words = typed.map((w) => (drop && w.length >= 5 ? w.slice(0, -drop) : w))
      const hits = built.map((e) => ({ e, r: rank(e, words) })).filter((h) => h.r > 0).sort((a, b) => a.r - b.r)
      if (!hits.length) continue
      return {
        lang: code,
        total: hits.length,
        results: hits.slice(0, limit).map(({ e }) => {
          const folded = fold(e.text)
          const at = words.map((w) => folded.indexOf(w)).find((i) => i >= 0) ?? 0
          const from = Math.max(0, at - 50)
          const cut = e.text.slice(from, from + SNIPPET_CHARS)
          return {
            page: e.page.slug,
            section: e.section?.id ?? null,
            title: e.section ? `${e.page.title} › ${e.section.title}` : e.page.title,
            snippet: `${from ? '…' : ''}${cut}${from + SNIPPET_CHARS < e.text.length ? '…' : ''}`,
            url: e.section?.url ?? e.page.html,
          }
        }),
      }
    }
    return { lang: code, total: 0, results: [] }
  }

  async function readPage(slug: string, anchor: string | undefined, lang: string | undefined): Promise<ToolResult> {
    const { lang: code, list } = await pages(lang)
    const page = list.find((p) => p.slug === slug)
    if (!page) return errorResult(`Unknown page "${slug}". Valid pages: ${list.map((p) => p.slug).join(', ')}`)
    const { markdown, blocks } = await load(code, page)
    const id = anchor?.replace(/^#/, '')
    const block = id ? blocks.find((b) => b.id === id) : undefined
    if (id && !block) return errorResult(`Unknown section "${id}" on page "${slug}". Valid sections: ${blocks.map((b) => b.id).join(', ')}`)
    const url = block?.url ?? page.html
    const body = block?.markdown ?? markdown
    if (body.length <= MAX_READ_CHARS) return textResult(`URL: ${url}\n\n${body}`)
    const smaller = blocks.filter((b) => !block || (b.id !== block.id && block.markdown.includes(b.markdown))).map((b) => b.id)
    const hint = smaller.length ? ` Pass section to read a smaller part: ${smaller.join(', ')}` : ` Open the URL for the rest.`
    return textResult(`URL: ${url}\n\n${body.slice(0, MAX_READ_CHARS)}\n\n[Truncated at ${MAX_READ_CHARS} of ${body.length} characters.${hint}]`)
  }

  return { search, readPage }
}

/** `fetchFn` is only for tests. */
export function registerDocsTools(server: McpServer, fetchFn: typeof fetch = fetch): void {
  const docs = createDocs(fetchFn)
  const annotations = { readOnlyHint: true, destructiveHint: false }
  const lang = z.string().max(10).optional().describe('Documentation language: hu, en, sk, de or ro. Default en.')
  const safely = async (run: () => Promise<ToolResult>): Promise<ToolResult> => {
    try {
      return await run()
    } catch (e) {
      const reason = e instanceof z.ZodError || e instanceof SyntaxError ? 'invalid docs index'
        : e instanceof Error ? e.message : String(e)
      return errorResult(`The documentation at ${DOCS_ORIGIN} is not reachable right now (${reason}). Try again later or open ${DOCS_ORIGIN}/llms.txt`)
    }
  }

  server.registerTool('haszno_docs_search', {
    description: 'Search the Haszno developer documentation (docs.haszno.com): HTTP API, CLI, MCP tools, webshop guide, error codes. Returns page, section id, title, snippet and URL; read the text with haszno_docs_read.',
    inputSchema: {
      query: z.string().min(1).max(200).describe('Words to find; all must match. Case and accents are ignored.'),
      lang,
      limit: z.number().int().min(1).max(20).optional().describe('Number of results, default 8.'),
    },
    annotations,
  }, ({ query, lang, limit }) => safely(async () => textResult(JSON.stringify(await docs.search(query, lang, limit ?? 8), null, 2))))

  server.registerTool('haszno_docs_read', {
    description: 'Read a page, or one section of a page, of the Haszno developer documentation as Markdown. Use the page and section values of haszno_docs_search.',
    inputSchema: {
      page: z.string().min(1).max(80).describe('Page slug, for example "errors" or "mcp".'),
      section: z.string().max(120).optional().describe('Section id (the URL anchor). Omit for the whole page.'),
      lang,
    },
    annotations,
  }, ({ page, section, lang }) => safely(() => docs.readPage(page, section, lang)))
}
