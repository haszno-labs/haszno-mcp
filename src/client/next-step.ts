/**
 * What an agent should do after a failed tool call, by the status and code of the API error. Added to the tool's
 * answer by tool-context.ts, in the stdio server only: the hosted server gives its own advice.
 */

export const NEXT_STEP = 'Next step:'

export interface CallFailure {
  /** HTTP status; undefined when no answer arrived (timeout, network). */
  status?: number
  code?: string
  message: string
  /** The request may have changed something. */
  write?: boolean
}

const KEYS_PAGE = 'Beállítások › API-kulcsok (Settings › API keys, https://haszno.com/app/api-kulcsok)'

export function nextStep({ status, code = '', message, write }: CallFailure): string | undefined {
  const step = advice()
  return step && `${NEXT_STEP} ${step}`

  function advice(): string | undefined {
    if (status === undefined) {
      return write
        ? 'no answer arrived, so the change may have been made. Do not repeat it: read the present state first.'
        : 'no answer arrived. Nothing was changed; try once more, then run haszno_account_doctor to check the connection.'
    }
    if (status === 401) {
      return code === 'key_not_accepted_here'
        ? 'this address does not take an API key directly. Use haszno_api_read to read it, haszno_api_call to change something.'
        : `the credential is missing, wrong, expired or revoked; retrying will not help. Run haszno_account_doctor. The shop owner makes a new key under ${KEYS_PAGE}; put it in HASZNO_API_TOKEN and restart this server.`
    }
    if (status === 403) {
      if (code === 'token_area_forbidden') return `this API key is limited to some areas of Haszno; do not retry. Tell the user which area the task needs: the shop owner can make a key with it under ${KEYS_PAGE}.`
      if (code === 'token_store_forbidden') return `this API key is for one connected store only; do not retry. The shop owner can make a key for the whole account under ${KEYS_PAGE}.`
      if (code === 'write_scope_required' || /\bwrite\b|csak olvasásra|írási jogú/i.test(message)) {
        return `this API key is read-only, so nothing changed; do not retry. Tell the user what you wanted to change: the shop owner can make a key with write scope under ${KEYS_PAGE}.`
      }
      return 'this is not allowed here; do not repeat the same call. Tell the user what was refused and why.'
    }
    if (status === 429) {
      return code === 'token_daily_cap'
        ? 'the daily limit of this API key is used up; every call is refused until midnight UTC. Tell the user what is still missing.'
        : 'too many requests; nothing was changed. Wait at least a minute, or as long as the message says, then call once.'
    }
    return undefined
  }
}
