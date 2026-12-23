/** The one version source: package.json (tsup inlines it into dist/). */
import pkg from '../package.json' with { type: 'json' }

export const VERSION: string = pkg.version
export const USER_AGENT = `haszno-mcp/${VERSION}`
