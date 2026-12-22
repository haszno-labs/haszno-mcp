import { readdirSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

const read = (dir: string) => readdirSync(new URL(dir, import.meta.url)).filter((f) => f.endsWith('.ts'))
  .map((f) => readFileSync(new URL(dir + f, import.meta.url), 'utf8')).join('\n')

// A widget button calls its tool by name from inside an HTML string, so the compiler cannot check it.
it('the buttons of the UI widgets call registered tools', () => {
  const tools = read('../tools/')
  const called = [...new Set([...read('../ui/').matchAll(/__mcpCallTool\('(haszno_[a-z_]+)'/g)].map((m) => m[1]!))]
  expect(called.length).toBeGreaterThan(4)
  expect(called.filter((name) => !tools.includes(`'${name}'`))).toEqual([])
})
