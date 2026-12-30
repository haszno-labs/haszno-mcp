/**
 * The engine of haszno_page_inspect, the same as `haszno page look` in haszno-cli: opens a page in ego-browser, under the
 * policy of its frame, and tells what it looks like, what is broken and whether its buttons work.
 *
 * The browser gets the page from a server that lives only while looking; it never gets the API key or a session.
 */
import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { slugOf, type Format } from './page-content.js'
import { closeScript, FRAME_POLICY, lookDocument, lookScript, MAX_ERRORS, MAX_MESSAGE, MAX_SNAPSHOT, VIEWS, type Size, type Step } from './page-look-script.js'

const VIEW_LIMIT_MS = 90_000
const CLOSE_LIMIT_MS = 10_000
export const MAX_STEPS = 20
export const MAX_WAIT_MS = 5000
const MAX_OUTPUT = 4 * 1024 * 1024
/** ego-browser's package.json. */
const EGO_NODE = 22
const INSTALL = 'Install: git clone https://github.com/opencue/agenticbrowser.git && cd agenticbrowser && sh skills/ego-browser/scripts/install.sh (on Windows: https://github.com/opencue/agenticbrowser/releases/latest)'
const KINDS = ['error', 'rejection', 'console', 'blocked'] as const

interface Problem { kind: (typeof KINDS)[number]; message: string; line?: number }
interface StepResult { step: Step; ok: boolean; detail: string; changed: boolean }
export interface View {
  size: Size; width: number; height: number; screenshot: string; snapshot: string; truncated: boolean
  errors: Problem[]; brokenImages: string[]; overflow: { pageWidth: number; elements: { selector: string; right: number }[] } | null; steps: StepResult[]
}

export interface Run { code: number | null; stdout: string; stderr: string; timedOut: boolean; missing: boolean }
/** Starts `ego-browser nodejs` with a program on its stdin; ends when it does, or at the limit or the signal by killing it. */
export type StartEgo = (script: string, options: { limitMs: number; signal?: AbortSignal }) => Promise<Run>

/** Only the process started here is stopped, with its own children on Windows, where a shell stands between. */
function kill(child: ReturnType<typeof spawn>): void {
  if (process.platform === 'win32' && child.pid) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'])
  else child.kill('SIGKILL')
}

export const startEgo: StartEgo = (script, { limitMs, signal }) => new Promise((done) => {
  const env: NodeJS.ProcessEnv = { ...process.env, EGO_LINUX_TASK_SPACE_STORAGE: 'isolated', EGO_LINUX_CURSOR: '0' }
  for (const name of Object.keys(env)) if (/^HASZNO_/i.test(name)) delete env[name]
  // Windows starts a .cmd file through a shell only; the command line is fixed.
  const child = spawn('ego-browser', ['nodejs'], { env, shell: process.platform === 'win32', windowsHide: true })
  const run: Run = { code: null, stdout: '', stderr: '', timedOut: false, missing: false }
  const stop = () => kill(child)
  const timer = setTimeout(() => { run.timedOut = true; stop() }, limitMs)
  const finish = (code: number | null) => {
    clearTimeout(timer)
    signal?.removeEventListener('abort', stop)
    // A browser it started may still hold these open.
    child.stdout.destroy()
    child.stderr.destroy()
    done({ ...run, code })
  }
  child.stdout.setEncoding('utf8').on('data', (part: string) => { if (run.stdout.length < MAX_OUTPUT) run.stdout += part })
  child.stderr.setEncoding('utf8').on('data', (part: string) => { if (run.stderr.length < MAX_OUTPUT) run.stderr += part })
  child.on('error', (error: NodeJS.ErrnoException) => {
    run.missing = error.code === 'ENOENT'
    run.stderr ||= error.message
    finish(null)
  })
  // After "exit" the last output may still be on its way; "close" may never come while a browser holds the pipe.
  child.on('exit', (code) => setTimeout(() => finish(code), 200))
  child.on('close', finish)
  child.stdin.on('error', () => {})
  child.stdin.end(script)
  if (signal?.aborted) stop()
  else signal?.addEventListener('abort', stop, { once: true })
})

/** Serves one document, on one unguessable path, to this computer only. */
export async function servePage(document: string): Promise<{ url: string; close: () => void }> {
  const path = `/${randomBytes(16).toString('hex')}`
  let host = ''
  const server = createServer((request, response) => {
    const status = request.headers.host !== host ? 403 : request.url !== path || request.method !== 'GET' ? 404 : 200
    response.writeHead(status, {
      'Content-Security-Policy': FRAME_POLICY, 'Content-Type': 'text/html; charset=utf-8', 'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
    })
    response.end(status === 200 ? document : '')
  })
  await new Promise<void>((ready, fail) => { server.once('error', fail).listen(0, '127.0.0.1', ready) })
  host = `127.0.0.1:${(server.address() as AddressInfo).port}`
  return { url: `http://${host}${path}`, close: () => { server.close(); server.closeAllConnections() } }
}

const text = (value: unknown, max: number): string => (typeof value === 'string' ? value.slice(0, max) : '')
const items = (value: unknown, max: number): Record<string, unknown>[] => (Array.isArray(value) ? value.slice(0, max).filter((v) => v && typeof v === 'object') : [])
const emptyView = (size: Size): View => ({ size, width: VIEWS[size].width, height: VIEWS[size].height, screenshot: '', snapshot: '', truncated: false, errors: [], brokenImages: [], overflow: null, steps: [] })

/** The answer after the mark. The page can shape parts of it, so only the known fields are taken, within their limits. */
export function parseAnswer(stdout: string, mark: string, size: Size, steps: Step[]): View | undefined {
  const line = stdout.split('\n').find((l) => l.startsWith(mark))
  let a: Record<string, unknown>
  try {
    a = JSON.parse(line!.slice(mark.length)) as Record<string, unknown>
  } catch {
    return undefined
  }
  const over = a.overflow as { pageWidth?: unknown; elements?: unknown } | null
  const results = items(a.steps, MAX_STEPS)
  return {
    ...emptyView(size),
    screenshot: text(a.screenshot, 4096),
    snapshot: text(a.snapshot, MAX_SNAPSHOT),
    truncated: a.truncated === true,
    errors: items(a.errors, MAX_ERRORS).map((e) => ({
      kind: KINDS.find((k) => k === e.kind) ?? 'error', message: text(e.message, MAX_MESSAGE), ...(typeof e.line === 'number' && { line: e.line }),
    })),
    brokenImages: Array.isArray(a.brokenImages) ? a.brokenImages.slice(0, 20).map((src) => text(src, 200)) : [],
    overflow: over ? { pageWidth: Number(over.pageWidth) || 0, elements: items(over.elements, 5).map((e) => ({ selector: text(e.selector, 120), right: Number(e.right) || 0 })) } : null,
    steps: steps.map((step, i) => ({ step, ok: results[i]?.ok === true, detail: text(results[i]?.detail, MAX_MESSAGE) || 'did not run', changed: results[i]?.changed === true })),
  }
}

export const good = (v: View) => !v.errors.length && !v.brokenImages.length && !v.overflow && v.steps.every((s) => s.ok)

/** Looks at the page in each size, one after the other; the pictures go into `dir`. */
export async function look(source: { title: string; content: string; format: Format }, sizes: Size[], steps: Step[], dir: string, signal: AbortSignal, start: StartEgo): Promise<View[]> {
  const id = randomBytes(6).toString('hex')
  const name = slugOf(source.title) || 'page'
  const server = await servePage(lookDocument(source.content, source.format))
  const views: View[] = []
  // The schema caps explicit pauses at 20 × 5 s; keep the browser's own budget separate.
  const limitMs = VIEW_LIMIT_MS + steps.reduce((sum, step) => sum + (step.do === 'wait' ? step.ms : 0), 0)
  try {
    for (const size of sizes) {
      const space = `haszno-look-${id}-${size}`
      const mark = `haszno-look:${randomBytes(16).toString('hex')}:`
      const screenshot = join(dir, `${name}-${size}-${id}.png`)
      const run = await start(lookScript({ space, mark, url: server.url, size, screenshot, steps }), { limitMs, signal })
      const failed = run.timedOut || run.code !== 0
      let view = parseAnswer(run.stdout, mark, size, steps)
      let warning = ''
      if (!run.missing && (signal.aborted || failed || !view)) {
        const close = await start(closeScript(space), { limitMs: CLOSE_LIMIT_MS })
        if (close.timedOut || close.code !== 0) warning = `Browser cleanup failed: check task space ${space}.`
      }
      if (signal.aborted) throw new Error(`Interrupted: the page was not looked at. ${warning}`.trim())
      if (view) {
        if (view.screenshot !== screenshot || !existsSync(screenshot)) {
          view.screenshot = ''
          view.errors.push({ kind: 'error', message: 'The browser did not produce the requested screenshot.' })
        }
        if (failed) view.errors.push({ kind: 'error', message: run.timedOut ? 'The browser timed out during cleanup.' : 'The browser exited unsuccessfully.' })
      } else {
        const message = run.timedOut ? `Not finished in ${limitMs / 1000} seconds.`
          : run.missing ? `Looking at a page needs ego-browser on this computer (Node ${EGO_NODE} or newer). ${INSTALL}`
          : `ego-browser could not look at the page (exit code: ${run.code ?? '–'}). ${run.stderr.trim().slice(0, 500)}`
        if (!views.length && (run.missing || (!run.timedOut && sizes.length === 1))) throw new Error(`${message} ${warning}`.trim())
        view = emptyView(size)
        view.errors.push({ kind: 'error', message })
        view.steps = steps.map(step => ({ step, ok: false, detail: 'unknown whether it ran', changed: false }))
      }
      if (warning) view.errors.push({ kind: 'error', message: warning })
      views.push(view)
    }
  } finally {
    server.close()
  }
  return views
}
