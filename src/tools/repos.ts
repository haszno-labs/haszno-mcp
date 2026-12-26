import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { HasznoClient } from '../client/index.js'

export const REPO_MERGE_POLICY = 'A pull requestet kizárólag ember vonhatja össze a GitHubon.'

const repoId = z.number().int().positive().describe('A Hasznón bekötött kódtár azonosítója.')
const changeId = z.number().int().positive().describe('A Haszno-módosítás azonosítója.')
const branch = z.string().trim().regex(/^[A-Za-z0-9._\/-]{1,120}$/)
  .refine((value) => !value.includes('..'), 'Érvénytelen ágnév')
const path = z.string().min(1).max(400).refine(
  (value) => value === value.trim() && !value.includes('\\') && !value.includes('\0') &&
    value.split('/').every((part) => part !== '' && part !== '.' && part !== '..'),
  'Érvénytelen fájlútvonal',
)
const writePath = path.refine(
  (value) => !/^\.(git|github\/workflows)\//.test(value) && !/(^|\/)\.env[^/]*$/.test(value),
  'Ezt a fájlt az ügynök nem módosíthatja',
)
const splitChange = 'Bontsd a módosítást több commitra.'
const files = z.array(z.union([
  z.strictObject({ path: writePath, content: z.string() }),
  z.strictObject({ path: writePath, delete: z.literal(true) }),
])).min(1).max(50)
  .refine((items) => new Set(items.map((item) => item.path)).size === items.length, 'Egy fájl csak egyszer szerepelhet')
  .refine(
    (items) => items.every((item) => !('content' in item) || Buffer.byteLength(item.content) <= 1_000_000),
    `Egy fájl legfeljebb 1 000 000 bájt lehet UTF-8 kódolással. ${splitChange}`,
  )
  .refine(
    (items) => items.reduce((size, item) => size + ('content' in item ? Buffer.byteLength(item.content) : 0), 0) <= 3_000_000,
    `A fájlok összesen legfeljebb 3 000 000 bájtot tehetnek ki UTF-8 kódolással. ${splitChange}`,
  )
  .describe('Add meg a teljes új fájltartalmat a content mezőben, törléshez pedig a delete mező legyen true.')
const message = z.string().trim().min(3).max(500)

const readOnly = { readOnlyHint: true, openWorldHint: true }
const write = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true }
const checkBeforeRetry = 'Időtúllépés után ellenőrizd a módosítás állapotát a haszno_repo_list_changes eszközzel, mielőtt újrapróbálod.'
const description = (text: string) => `${text} ${REPO_MERGE_POLICY}`
const json = (value: unknown) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(value) }],
})

function validateCommitBody<T>(body: T): T {
  if (Buffer.byteLength(JSON.stringify(body)) > 4_000_000) {
    throw new Error(`A JSON-kérés törzse legfeljebb 4 000 000 bájt lehet. ${splitChange}`)
  }
  return body
}

export function registerRepoTools(server: McpServer, client: HasznoClient): void {
  server.registerTool('haszno_repo_list', {
    title: 'Bekötött kódtárak listázása',
    description: description('Felsorolja a bolthoz kapcsolt GitHub-kódtárakat és a kapcsolat állapotát.'),
    annotations: readOnly,
    inputSchema: {},
  }, async () => json(await client.repos.list()))

  server.registerTool('haszno_repo_tree', {
    title: 'Kódtár fájlfája',
    description: description('Listázza a kódtár fájljait és mappáit a megadott ágon, illetve mappában, ha megadod.'),
    annotations: readOnly,
    inputSchema: { repoId, ref: branch.optional(), path: path.optional() },
  }, async ({ repoId, ...params }) => json(await client.repos.tree(repoId, params)))

  server.registerTool('haszno_repo_read_file', {
    title: 'Fájl olvasása a kódtárból',
    description: description('Visszaadja a fájl tartalmát, és jelzi, ha a méretkorlát miatt csonkolta.'),
    annotations: readOnly,
    inputSchema: { repoId, path, ref: branch.optional() },
  }, async ({ repoId, ...params }) => json(await client.repos.readFile(repoId, params)))

  server.registerTool('haszno_repo_search', {
    title: 'Keresés a kódban',
    description: description('Keres a megadott kódtár kódjában, és visszaadja a találatok elérési útját.'),
    annotations: readOnly,
    inputSchema: { repoId, q: z.string().trim().min(2).max(200).describe('Keresőkifejezés.') },
  }, async ({ repoId, q }) => json(await client.repos.search(repoId, q)))

  server.registerTool('haszno_repo_list_runs', {
    title: 'GitHub Actions-futások listázása',
    description: description('Listázza a kódtár GitHub Actions-futásait és az eredményüket.'),
    annotations: readOnly,
    inputSchema: { repoId },
  }, async ({ repoId }) => json(await client.repos.listRuns(repoId)))

  server.registerTool('haszno_repo_list_changes', {
    title: 'Változtatási javaslatok listázása',
    description: description('Listázza a Hasznón keresztül nyitott pull requesteket és az állapotukat.'),
    annotations: readOnly,
    inputSchema: { repoId },
  }, async ({ repoId }) => json(await client.repos.listChanges(repoId)))

  server.registerTool('haszno_repo_get_change', {
    title: 'Változtatási javaslat részletei',
    description: description('Megmutatja a pull request állapotát, az ellenőrzéseket, a hozzászólásokat és az érintett fájlokat.'),
    annotations: readOnly,
    inputSchema: { repoId, changeId },
  }, async ({ repoId, changeId }) => {
    const change = await client.repos.getChange(repoId, changeId)
    const result = json(change)
    if (change.checksUnavailable) {
      result.content.push({ type: 'text', text: 'A GitHub-ellenőrzések nem érhetők el.' })
    }
    return result
  })

  server.registerTool('haszno_repo_propose_change', {
    title: 'Pull request nyitása',
    description: description(
      'A megadott fájlokból commitot készít egy új, haszno/ előtagú ágon, és pull requestet nyit. ' +
      'Ha a kódtárnál a mergeDeploys értéke true, a leírásban jelezd, hogy az összevonás élesítést indít. ' +
      checkBeforeRetry,
    ),
    annotations: write,
    inputSchema: {
      repoId,
      title: z.string().trim().min(3).max(200),
      body: z.string().trim().max(20_000).optional(),
      branch: branch.optional().describe('Ágnév utótagja. A Haszno adja hozzá a haszno/ előtagot és az egyedi azonosítót.'),
      baseBranch: branch.optional().describe('Célág. Alapértelmezésben a kódtár alapértelmezett ága.'),
      commitMessage: message.optional(),
      draft: z.boolean().optional(),
      files,
    },
  }, async ({ repoId, ...body }) => json(await client.repos.proposeChange(repoId, validateCommitBody(body))))

  server.registerTool('haszno_repo_add_commit', {
    title: 'Új commit a változtatási javaslathoz',
    description: description(`Commitot ad a nyitott pull request haszno/ előtagú ágához. ${checkBeforeRetry}`),
    annotations: write,
    inputSchema: { repoId, changeId, message, files },
  }, async ({ repoId, changeId, ...body }) => json(await client.repos.addCommit(repoId, changeId, validateCommitBody(body))))

  server.registerTool('haszno_repo_comment', {
    title: 'Hozzászólás a pull requesthez',
    description: description('Hozzászólást küld a Hasznón keresztül nyitott pull requesthez.'),
    annotations: { ...write, destructiveHint: false },
    inputSchema: { repoId, changeId, body: z.string().trim().min(1).max(20_000) },
  }, async ({ repoId, changeId, body }) => json(await client.repos.comment(repoId, changeId, { body })))

  server.registerTool('haszno_repo_skill', {
    title: 'Útmutató a kódtárak használatához',
    description: description('Bemutatja a kódolvasást, a változtatási javaslat elkészítését és a pull request átadását.'),
    annotations: { readOnlyHint: true, openWorldHint: false },
    inputSchema: {},
  }, async () => ({
    content: [{
      type: 'text',
      text: [
        '1. A haszno_repo_list megmutatja a bekötött kódtárakat. A kódtárak API-műveleteihez Haszno bolt-token kell.',
        '2. A haszno_repo_tree, a haszno_repo_search és a haszno_repo_read_file segítségével nézd át a kódot.',
        '3. A haszno_repo_propose_change segítségével nyiss pull requestet haszno/ előtagú ágon. ' +
          'A .git/, a .github/workflows/ és a .env* fájlok módosítása tilos. ' +
          'Ha a mergeDeploys értéke true, a PR leírásában jelezd, hogy az összevonás élesítést indít.',
        '4. A haszno_repo_get_change és a haszno_repo_list_runs segítségével ellenőrizd az állapotot. ' +
          'A haszno_repo_add_commit ugyanarra az ágra tesz új commitot, a haszno_repo_comment hozzászólást küld.',
        `5. Add át a pull request linkjét és az ellenőrzések eredményét. ${REPO_MERGE_POLICY}`,
      ].join('\n\n'),
    }],
  }))
}
