import { afterEach, describe, expect, it, vi } from 'vitest'
import { request, UNCERTAIN_WRITE } from '../client/http.js'

const answer = (status: number, headers?: Record<string, string>) =>
  () => new Response(JSON.stringify(status < 400 ? { ok: true } : { error: 'hiba' }), { status, headers })
const reset = () => {
  throw new Error('reset')
}

/** Answers in order; the last one repeats. */
function setup(...answers: Array<() => Response>) {
  let i = 0
  const fetch = vi.fn(async () => answers[Math.min(i++, answers.length - 1)]!())
  const run = (method: string) => request(method, '/api/x', undefined, { fetch, retryDelayMs: 0, noEnvFallback: true })
  return { fetch, run }
}

const writes = ['POST', 'PUT', 'PATCH', 'DELETE']

afterEach(() => vi.useRealTimers())

describe('reads are retried', () => {
  it.each([['network error', reset], ['500', answer(500)], ['429', answer(429)]])('after a %s', async (_name, first) => {
    const { fetch, run } = setup(first, answer(200))
    await expect(run('GET')).resolves.toEqual({ ok: true })
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('at most three times, without the uncertainty note', async () => {
    const { fetch, run } = setup(answer(503))
    await expect(run('GET')).rejects.toMatchObject({ status: 503, message: 'hiba' })
    expect(fetch).toHaveBeenCalledTimes(3)
  })
})

describe('writes', () => {
  it.each(writes)('%s is sent once after a network error and says the outcome is uncertain', async (method) => {
    const { fetch, run } = setup(reset, answer(200))
    await expect(run(method)).rejects.toThrow(UNCERTAIN_WRITE)
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it.each(writes)('%s is sent once after a 502 and says the outcome is uncertain', async (method) => {
    const { fetch, run } = setup(answer(502), answer(200))
    await expect(run(method)).rejects.toMatchObject({ status: 502, message: `hiba — ${UNCERTAIN_WRITE}` })
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('a timeout is uncertain too', async () => {
    const fetch = vi.fn((_url: unknown, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(init.signal!.reason))
    }))
    await expect(request('POST', '/api/x', {}, { fetch, timeoutMs: 5, noEnvFallback: true })).rejects.toThrow(UNCERTAIN_WRITE)
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('a refusal (400) carries no uncertainty note', async () => {
    const { run } = setup(answer(400))
    await expect(run('POST')).rejects.toMatchObject({ status: 400, message: 'hiba' })
  })

  it.each(writes)('%s is retried after a 429', async (method) => {
    const { fetch, run } = setup(answer(429), answer(200))
    await expect(run(method)).resolves.toEqual({ ok: true })
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})

describe('Retry-After', () => {
  it('a short one is waited for', async () => {
    vi.useFakeTimers()
    const { fetch, run } = setup(answer(429, { 'Retry-After': '7' }), answer(200))
    const done = run('POST')
    await vi.advanceTimersByTimeAsync(6_999)
    expect(fetch).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    await expect(done).resolves.toEqual({ ok: true })
  })

  it('a long one is ignored in favour of the back-off', async () => {
    const { fetch, run } = setup(answer(429, { 'Retry-After': '3600' }), answer(200))
    await expect(run('POST')).resolves.toEqual({ ok: true })
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})
