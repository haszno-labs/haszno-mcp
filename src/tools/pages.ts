/**
 * Haszno Artifacts: the owner's saved pages. Run on the hosted server (see hosted.ts), with the same names, inputs and
 * annotations as there. Sharing is not here on purpose: only the signed-in owner switches it on, in the page's share window.
 */
import { z } from 'zod'
import type { HostedTool } from './hosted.js'

const project = z.string().regex(/^[a-z0-9-]{1,64}$/).default('workspace')
  .describe('"workspace" (the whole shop account) or a project id from haszno_page_list.')
const slugFormat = z.string().regex(/^[a-z0-9][a-z0-9-]{0,62}$/)
const slug = slugFormat.describe('Last part of the address, from haszno_page_list.')
const revision = z.string().uuid()
const offset = z.coerce.number().int().min(0).max(1_100_000).default(0).describe('nextOffset of the answer before.')
const note = z.string().trim().max(300).optional().describe('What changed in this version.')
const agent = z.string().trim().max(60).optional().describe('Your name, e.g. "Claude Code".')
const title = z.string().trim().min(1).max(100)

export const PAGE_TOOLS: HostedTool[] = [
  {
    name: 'haszno_page_save', title: 'Artifacts: save page', write: true, destructive: false,
    description:
      'Save a finished result worth looking at again (report, plan, comparison, chart, design, small tool) as a page in Haszno Artifacts, and give the owner the returned url. ' +
      'Private until the owner shares it. Not for short answers or work in progress. To update a page, save the same slug with its current revision instead of making a second one; for a small change use haszno_page_edit. ' +
      'At most 900 KB, self-contained: it runs sandboxed, with inline CSS and JavaScript only; pictures and fonts only as data: URLs; no external files, fetch, forms or localStorage. ' +
      'Never put passwords, keys or customers\' personal data in it.',
    input: {
      title: title.describe('Title of the page.'),
      html: z.string().min(1).describe('The content in the given format; for html one complete document.'),
      format: z.enum(['html', 'markdown', 'svg']).optional().describe('Omit to keep the present one; html for a new page.'),
      task: z.string().trim().max(500).optional().describe('What the owner asked for, in their words. Left out: the earlier one stays.'),
      note, agent,
      slug: slugFormat.optional().describe('Last part of the address: a-z, 0-9 and "-". Made from the title when left out.'),
      project,
      revision: revision.optional().describe('Only to replace an existing page: its current revision.'),
    },
  },
  {
    name: 'haszno_page_edit', title: 'Artifacts: edit page', write: true, destructive: false,
    description:
      'Change a few passages of a saved page without sending the whole page again; saved as a new version. Each old_text must stand exactly once in the page. ' +
      'The edits are applied in order, and nothing is saved when one of them fails.',
    input: {
      slug, project, revision: revision.describe('Current revision of the page.'),
      edits: z.array(z.object({ old_text: z.string().min(1), new_text: z.string() })).min(1).max(50)
        .describe('Exact passages of the source and what stands there instead; an empty new_text deletes the passage.'),
      title: title.optional().describe('New title; left out: it stays.'), note, agent,
    },
  },
  {
    name: 'haszno_page_list', title: 'Artifacts: list pages', input: { offset },
    description:
      'List the pages of Haszno Artifacts (title, address, revision, link, size, public link, number of invited people) and the projects a page can belong to. Use nextOffset until it is null. ' +
      'Only the owner can share a page: in the opened page, with the button „Megosztás”.',
  },
  {
    name: 'haszno_page_get', title: 'Artifacts: read page',
    description: 'Read the source of one saved page, in parts of about 6,000 characters. Use nextOffset until it is null, and join only parts with the same revision.',
    input: { slug, project, offset, revision: revision.optional().describe('A kept version, from haszno_page_versions. Left out: the present one.') },
  },
  {
    name: 'haszno_page_versions', title: 'Artifacts: versions', input: { slug, project, offset },
    description: 'List the kept versions of one page, newest first. Use nextOffset until it is null.',
  },
  {
    name: 'haszno_page_restore', title: 'Artifacts: restore version', write: true, destructive: false,
    description: 'Bring back an earlier version of a page as a new version. Only when the owner asks for it.',
    input: {
      slug, project,
      version: revision.describe('Revision of the version to bring back.'),
      revision: revision.describe('Current revision of the page.'),
    },
  },
  {
    name: 'haszno_page_delete', title: 'Artifacts: delete page', write: true,
    description:
      'Delete a page with all its versions, its public link and its invitations. It cannot be undone. Without confirm:true it deletes nothing and shows what would be lost: ' +
      'show that to the owner, and call again with confirm:true only after their yes.',
    input: { slug, project, revision: revision.describe('Current revision of the page.'), confirm: z.boolean().optional().describe('true: really delete.') },
  },
]
