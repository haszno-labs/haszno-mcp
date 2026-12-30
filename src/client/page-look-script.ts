/**
 * What `haszno page look` sends out: the document the browser opens (with the collector in it) and the program
 * for `ego-browser nodejs`. Everything variable goes into the program as one JSON value, never as code.
 */
import type { Format } from './page-content.js'

/** The policy of the web page's frame (api/src/security/index.ts); `sandbox` also takes the page's origin away. */
export const FRAME_POLICY = "sandbox allow-scripts; default-src 'none'; frame-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'"
export const MAX_ERRORS = 50
export const MAX_MESSAGE = 300
export const MAX_SNAPSHOT = 20_000

export const VIEWS = {
  phone: { width: 375, height: 812, touch: true },
  desktop: { width: 1280, height: 800, touch: false },
} as const
export type Size = keyof typeof VIEWS

export type Step =
  | { do: 'click'; on: string }
  | { do: 'fill'; on: string; value: string }
  | { do: 'press'; key: string }
  | { do: 'wait'; ms: number }
  | { do: 'expect'; text: string }
  | { do: 'expect'; on: string }

/** Runs before the page's own scripts and removes its element, so that the page's markup stays as written. On one line: the page's line numbers stay right. */
const COLLECTOR = String.raw`<script>(function(){
var list=[],max=${MAX_ERRORS},size=${MAX_MESSAGE};
function text(v){try{return v&&v.message!==undefined?(v.name?v.name+': ':'')+v.message:typeof v==='object'&&v?JSON.stringify(v):String(v)}catch(e){return '?'}}
function add(kind,message,line){if(list.length<max)list.push({kind:kind,message:String(message).slice(0,size),line:line>0?line:undefined})}
var active=false;
addEventListener('__hasznoProbe',function(){active=true});
Object.defineProperty(window,'__hasznoLook',{value:function(){
active=false;dispatchEvent(new Event('__hasznoProbe'));return active?list.slice():null;
}});
addEventListener('error',function(e){if(e.target===window)add('error',e.message,e.lineno)});
addEventListener('unhandledrejection',function(e){add('rejection',text(e.reason))});
document.addEventListener('securitypolicyviolation',function(e){add('blocked',e.effectiveDirective+': '+e.blockedURI,e.lineNumber)});
var log=console.error;console.error=function(){add('console',Array.prototype.map.call(arguments,text).join(' '));return log.apply(console,arguments)};
['alert','confirm','prompt','open'].forEach(function(name){var real=window[name];window[name]=function(){add('blocked',name+'(): a keret nem engedi');return real.apply(window,arguments)}});
document.currentScript.remove();
})()</script>`.replace(/\n/g, '')

/** Where the doctype ends, or 0: a script before it would switch the page to quirks mode. */
function afterDoctype(html: string): number {
  let at = 0
  for (;;) {
    while (/[\s\uFEFF]/.test(html[at] ?? '')) at++
    if (!html.startsWith('<!--', at)) break
    const end = html.indexOf('-->', at + 4)
    if (end === -1) return 0
    at = end + 3
  }
  if (!/^<!doctype/i.test(html.slice(at, at + 9))) return 0
  return html.indexOf('>', at) + 1
}

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** The document to look at. Markdown is drawn by the server, for its signed-in owner only: here it is shown as plain text. */
export function lookDocument(content: string, format: Format): string {
  const shell = (body: string) => `<!doctype html>${COLLECTOR}<html><head><meta charset="utf-8"></head><body>${body}</body></html>`
  if (format === 'markdown') return shell(`<pre style="white-space:pre-wrap;overflow-wrap:anywhere;font:16px/1.5 sans-serif">${escapeHtml(content)}</pre>`)
  if (format === 'svg') return shell(content.replace(/^\s*<\?xml[^>]*>/, ''))
  const at = afterDoctype(content)
  return content.slice(0, at) + COLLECTOR + content.slice(at)
}

export interface ScriptData { space: string; mark: string; url: string; size: Size; screenshot: string; steps: Step[] }

/** JSON that is also safe as JavaScript source. */
const literal = (value: unknown) => JSON.stringify(value).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')

const PROGRAM = String.raw`
const view = DATA.view;
const task = await createTaskSpace(DATA.space);
const page = task.page("p1");
const answer = { screenshot: "", snapshot: "", truncated: false, errors: [], brokenImages: [], overflow: null, steps: [] };
const own = [];
const problem = (kind, message) => own.push({ kind, message: String(message).slice(0, 300) });
const reason = (error) => String((error && error.message) || error).split("\n")[0].slice(0, 300);
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const target = (on) => (on.startsWith("text=") ? on : "loc=css:" + on);

// A number for the visible text, the markup and the typed values.
const state = () => page.evaluate(() => {
  const fields = [...document.querySelectorAll("input,textarea,select")].map((f) => f.value + "|" + f.checked).join("\n");
  const all = (document.body ? document.body.innerText : "") + "\0" + document.documentElement.outerHTML + "\0" + fields;
  let a = 5381, b = 52711;
  for (let i = 0; i < all.length; i++) { const c = all.charCodeAt(i); a = (a * 33) ^ c; b = (b * 31) ^ c; }
  return all.length + ":" + (a >>> 0) + ":" + (b >>> 0);
});

const met = (step) => page.evaluate((s) => {
  const flat = (t) => t.replace(/\s+/g, " ").trim();
  const seen = flat(document.body?.checkVisibility({ visibilityProperty: true }) ? document.body.innerText : "");
  if (s.text !== undefined) return seen.includes(flat(s.text));
  if (s.on.startsWith("text=")) return seen.toLowerCase().includes(flat(s.on.slice(5).trim().replace(/^"(.*)"$/, "$1")).toLowerCase());
  return [...document.querySelectorAll(s.on)].some((e) => e.checkVisibility({ visibilityProperty: true }) && e.getClientRects().length > 0);
}, step);

async function act(step) {
  if (step.do === "click") { await page.click(target(step.on), { timeout: 5000 }); return "kattintva"; }
  if (step.do === "fill") { await page.fill(target(step.on), step.value, { timeout: 5000 }); return "kitöltve"; }
  if (step.do === "press") { await page.keyboard.press(step.key); return "lenyomva"; }
  if (step.do === "wait") { await pause(step.ms); return "kivárva"; }
  for (const end = Date.now() + 3000; ; await pause(150)) {
    if (await met(step)) return "látható";
    if (Date.now() > end) throw new Error("3 másodperc alatt sem jelent meg");
  }
}

// A held request leaves the window waiting; stopping it keeps the page itself on the screen.
async function stayed() {
  const held = (await page.events().catch(() => [])).filter((e) => e.method === "Fetch.requestPaused").map((e) => e.params.request.url);
  if (!held.length) return false;
  for (const url of held.slice(0, 5)) problem("blocked", "Az oldal elnavigálna ide, de a keret nem engedi: " + url);
  await page.cdp("Page.stopLoading").catch(() => {});
  return true;
}

async function look() {
  await page.cdp("Emulation.setDeviceMetricsOverride", { width: view.width, height: view.height, deviceScaleFactor: 1, mobile: false });
  await page.cdp("Emulation.setTouchEmulationEnabled", { enabled: view.touch });
  // The policy does not stop the page from sending its own window elsewhere: such a request is held and never goes out.
  await page.cdp("Fetch.enable", { patterns: DATA.held.map((urlPattern) => ({ urlPattern })) });
  const late = await page.goto(DATA.url, { timeout: 15000 }).then(() => null, (error) => error);
  await pause(500);
  const left = await stayed();
  if (late && !left) problem("error", "Az oldal nem töltött be 15 másodperc alatt (végtelen ciklus?): " + reason(late));
  let failed = late !== null && !left;
  for (const step of DATA.steps) {
    if (failed) { answer.steps.push({ step, ok: false, detail: "nem futott le: egy korábbi hiba megállította", changed: false }); continue; }
    let before = null;
    try {
      before = await state();
      const detail = await act(step);
      if (step.do !== "expect" && step.do !== "wait") await pause(300);
      await stayed();
      answer.steps.push({ step, ok: true, detail, changed: (await state()) !== before });
    } catch (error) {
      failed = true;
      answer.steps.push({ step, ok: false, detail: reason(error), changed: false });
    }
  }
  try {
    const found = await page.evaluate(() => {
      const wide = document.documentElement.scrollWidth;
      const elements = [];
      if (wide > innerWidth) {
        const listed = [];
        for (const e of document.body ? document.body.querySelectorAll("*") : []) {
          if (elements.length === 5) break;
          const box = e.getBoundingClientRect();
          const right = Math.round(box.right + scrollX);
          if (!box.width || right <= innerWidth + 1 || listed.some((l) => l.contains(e))) continue;
          let inside = false;
          for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) if (getComputedStyle(p).overflowX !== "visible") { inside = true; break; }
          if (inside) continue;
          listed.push(e);
          const name = e.id ? "#" + CSS.escape(e.id) : e.localName + [...e.classList].slice(0, 2).map((c) => "." + CSS.escape(c)).join("");
          elements.push({ selector: name.slice(0, 120), right });
        }
      }
      return {
        address: location.href.split("#")[0],
        errors: window.__hasznoLook?.() ?? [{ kind: "error", message: "The page error collector is no longer active." }],
        brokenImages: [...document.images].filter((i) => i.hasAttribute("src") && i.complete && !i.naturalWidth).slice(0, 20).map((i) => i.getAttribute("src").slice(0, 200)),
        overflow: wide > innerWidth ? { pageWidth: wide, elements } : null,
      };
    });
    if (found.address !== DATA.url) problem("blocked", "Az oldal elnavigált a saját címéről, ezt a keret nem engedi: a kép és a szöveg már nem az oldalé.");
    Object.assign(answer, { errors: found.errors, brokenImages: found.brokenImages, overflow: found.overflow });
  } catch (error) {
    problem("error", "Az oldal nem válaszol: " + reason(error));
    return;
  }
  try {
    const text = await page.snapshot({ scope: "full_page" });
    answer.truncated = text.length > DATA.maxSnapshot;
    answer.snapshot = text.slice(0, DATA.maxSnapshot);
  } catch (error) {
    problem("error", "Az oldal szövege nem olvasható: " + reason(error));
  }
  try {
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    answer.screenshot = await page.screenshot({ path: DATA.screenshot, fullPage: height <= 8000 });
  } catch (error) {
    problem("error", "Nem készült képernyőkép: " + reason(error));
  }
}

try {
  await look();
  answer.errors = own.concat(answer.errors);
  console.log(DATA.mark + JSON.stringify(answer));
} finally {
  // Not task.finish(): with isolated storage that always leaves the last tab, and so the space, behind.
  await completeTaskSpace(DATA.space, { keep: false });
}
`

/**
 * Patterns for every http(s) address outside the server of `url`: CDP has no "all but this", so they list, for each place
 * of its start, every other character that could stand there. A request that matches waits in the browser for good.
 */
export function heldPatterns(url: string): string[] {
  const start = new URL(url).origin + '/'
  const patterns: string[] = []
  for (let at = 'http'.length; at < start.length; at++) {
    for (let code = 33; code < 127; code++) {
      const char = String.fromCharCode(code)
      if (char !== start[at]) patterns.push(`${start.slice(0, at)}${/[*?\\]/.test(char) ? '\\' : ''}${char}*`)
    }
  }
  return patterns
}

/** The program that looks at one view. */
export function lookScript(data: ScriptData): string {
  return `const DATA = ${literal({ ...data, view: VIEWS[data.size], held: heldPatterns(data.url), maxSnapshot: MAX_SNAPSHOT })};\n${PROGRAM}`
}

/** Closes the space of a run that was stopped from outside. */
export function closeScript(space: string): string {
  return `const NAME = ${literal(space)};
const entry = (await listTaskSpaces()).find((s) => s.name === NAME);
if (entry) await completeTaskSpace(NAME, { keep: false });
`
}
