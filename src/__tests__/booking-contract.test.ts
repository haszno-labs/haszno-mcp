/**
 * What the booking tools send, compared with what the API accepts (PUT /api/agent/booking/setup, /hours, …).
 * The API drops unknown keys without an error, so a wrong shape looks like success: these tests look at the wire.
 */
import { describe, expect, it, vi } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { createClient } from '../client/index.js'
import { registerBookingTools } from '../tools/booking.js'

type Sent = { method: string; path: string; body: any }

async function connect(answer: (sent: Sent) => unknown = () => ({ ok: true }), approval: unknown = { id: 21 }) {
  const sent: Sent[] = []
  const fetch = vi.fn<typeof globalThis.fetch>(async (url, init) => {
    const request = {
      method: init?.method ?? 'GET',
      path: new URL(String(url)).pathname.replace('/api/agent/booking', ''),
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    }
    sent.push(request)
    return Response.json(request.path === '/api/agent/api-calls' ? approval : answer(request))
  })
  const server = new McpServer({ name: 't', version: '1' })
  registerBookingTools(server, createClient({ apiKey: 'haszno_test', baseUrl: 'https://api.example', fetch, noEnvFallback: true }))
  const client = new Client({ name: 't', version: '1' })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await Promise.all([server.connect(a), client.connect(b)])
  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await client.callTool({ name: `haszno_booking_${name}`, arguments: args })
    return { isError: result.isError === true, text: (result.content as Array<{ text: string }>)[0]!.text }
  }
  return { sent, call, client }
}

const MONDAY = { resourceId: null, weekday: 0, opensMin: 540, closesMin: 1020 }

describe('haszno_booking_apply_setup', () => {
  it('sends the hours as rows of minutes, 0 = Monday', async () => {
    const { sent, call } = await connect()
    await call('apply_setup', { confirm: true, hours: { mon: [{ open: '09:00', close: '17:00' }], sun: [{ open: '10:30', close: '24:00' }], sat: null } })
    expect(sent[0]!.body.body.hours).toEqual([MONDAY, { resourceId: null, weekday: 6, opensMin: 630, closesMin: 1440 }])
  })

  it('takes the hours of the hosted server as they are', async () => {
    const { sent, call } = await connect()
    await call('apply_setup', { dryRun: true, hours: [{ weekday: 0, opensMin: 540, closesMin: 1020, resourceId: 3 }] })
    expect(sent[0]!.body.hours).toEqual([{ ...MONDAY, resourceId: 3 }])
  })

  it('puts the theme and the headline where the API reads them', async () => {
    const { sent, call } = await connect()
    await call('apply_setup', {
      confirm: true, theme: { accent: '#0ea5e9' },
      page: { name: 'Szalon', slug: 'szalon', preset: 'salon', headline: 'Foglalj!', settings: { phone: '1', theme: { font: 'serif' } } },
    })
    expect(sent[0]!.body.body).toEqual({
      dryRun: false,
      page: { name: 'Szalon', slug: 'szalon', preset: 'salon', settings: { phone: '1', theme: { font: 'serif', headline: 'Foglalj!', accent: '#0ea5e9' } } },
    })
  })

  it('refuses page fields that would be dropped, such as published', async () => {
    const { sent, call } = await connect()
    const result = await call('apply_setup', { confirm: true, page: { published: true } })
    expect(result.isError).toBe(true)
    expect(sent).toHaveLength(0)
  })

  it('keeps a service that is not bookable online so, and refuses unknown fields instead of losing them', async () => {
    const { sent, call } = await connect()
    await call('apply_setup', { confirm: true, services: [{ name: 'Belső', isOnlineBookable: false }] })
    expect(sent[0]!.body.body.services).toEqual([{ name: 'Belső', isOnlineBookable: false }])
    for (const wrong of [
      { services: [{ name: 'A', price: 5000 }] }, { resources: [{ name: 'A', description: 'x' }] },
      { theme: { color: '#000000' } }, { hours: [{ weekday: 0, opensMin: 540, closesMin: 600, closed: true }] },
      { hours: { mon: [{ open: '09:00', close: '17:00', resourceId: 3 }] } },
    ]) expect((await call('apply_setup', { confirm: true, ...wrong })).isError).toBe(true)
    expect((await call('set_hours', { hours: { mon: [{ open: '09:00', close: '17:00', resourceId: 3 }] } })).isError).toBe(true)
    expect(sent).toHaveLength(1)
  })

  it.each([
    [{ monday: [{ open: '09:00', close: '17:00' }] }, /monday/],
    [{ mon: [{ open: '9 óra', close: '17:00' }] }, /9 óra/],
    [{ mon: [{ open: '17:00', close: '09:00' }] }, /17:00/],
  ])('refuses wrong hours %j before any request', async (hours, message) => {
    const { sent, call } = await connect()
    const result = await call('apply_setup', { confirm: true, hours })
    expect(result.isError).toBe(true)
    expect(result.text).toMatch(message)
    expect(sent).toHaveLength(0)
  })
})

describe('services and resources', () => {
  const lists = (sent: Sent) => sent.method === 'GET'
    ? { services: [{ id: 7, name: 'Hajvágás' }], resources: [{ id: 9, name: 'Anna' }] }
    : { id: 1 }

  it('previews case-insensitive matches and never updates by name alone', async () => {
    const { sent, call } = await connect(lists)
    const service = await call('upsert_service', { name: ' HAJVÁGÁS ', priceHuf: 5000, confirm: true })
    const resource = await call('upsert_resource', { name: 'anna', active: false })
    await call('upsert_service', { name: 'New', confirm: false })
    expect(JSON.parse(service.text)).toMatchObject({ preview: true, id: 7, name: 'Hajvágás', changes: [{ field: 'priceHuf', after: 5000 }] })
    expect(JSON.parse(resource.text)).toMatchObject({ preview: true, id: 9 })
    expect(sent.every(r => r.method === 'GET')).toBe(true)
  })

  it('does not request approval for an unchanged service', async () => {
    const { sent, call } = await connect(lists)
    const result = await call('upsert_service', { id: 7, name: 'Hajvágás', confirm: true })
    expect(JSON.parse(result.text)).toMatchObject({ changed: false })
    expect(sent.every(r => r.method === 'GET')).toBe(true)
  })

  it('does not report missing or decided resource requests as pending', async () => {
    const args = { id: 9, name: 'Anna', active: false, confirm: true }
    const missing = await connect(lists, {})
    expect((await missing.call('upsert_resource', args)).isError).toBe(true)
    const decided = await connect(lists, { id: 11, status: 'rejected' })
    expect(JSON.parse((await decided.call('upsert_resource', args)).text)).toMatchObject({
      pending: false, status: 'rejected', next: { actionId: 11 },
    })
  })

  it('only queues fields that differ from the current row', async () => {
    const { sent, call } = await connect(lists)
    await call('upsert_service', { id: 7, name: 'Hajvágás', priceHuf: 5000, confirm: true })
    expect(sent.at(-1)?.body.body).toEqual({ priceHuf: 5000 })
  })

  it('queues an explicit edit only after confirmation, never PATCHes directly', async () => {
    const { sent, call } = await connect(lists)
    const args = { id: 7, name: 'Női hajvágás' }
    await call('upsert_service', args)
    await call('upsert_service', { ...args, confirm: true, dryRun: true })
    await call('upsert_resource', { name: 'Béla', dryRun: true })
    expect(sent.every(r => r.method === 'GET')).toBe(true)
    const queued = await call('upsert_service', { ...args, confirm: true })
    expect(JSON.parse(queued.text)).toMatchObject({ pending: true })
    expect(sent.filter(r => r.method !== 'GET')).toEqual([{ method: 'POST', path: '/api/agent/api-calls',
      body: { method: 'PATCH', path: '/api/agent/booking/services/7', body: { name: args.name } } }])
  })

  it('fails closed for missing ids and ambiguous names', async () => {
    const { sent, call } = await connect(() => ({ resources: [{ id: 7, name: 'Anna' }, { id: 8, name: 'ANNA' }] }))
    for (const args of [{ name: 'anna' }, { id: 9, name: 'Bob' }]) {
      expect((await call('upsert_resource', { ...args, confirm: true })).isError).toBe(true)
    }
    expect(sent.every(r => r.method === 'GET')).toBe(true)
  })

  it('creates a new one, with 60 minutes unless told otherwise', async () => {
    const { sent, call } = await connect(lists)
    await call('upsert_service', { name: 'Festés' })
    await call('upsert_resource', { name: 'Béla' })
    expect(sent.filter((r) => r.method === 'POST').map((r) => r.body)).toEqual([{ name: 'Festés', durationMin: 60 }, { name: 'Béla' }])
  })
})

describe('haszno_booking_set_hours', () => {
  it('shows the present and the new hours first, and writes only with confirm', async () => {
    const { sent, call } = await connect(() => ({ hours: [MONDAY] }))
    const preview = await call('set_hours', { hours: { tue: [{ open: '08:00', close: '12:00' }] } })
    expect(JSON.parse(preview.text)).toMatchObject({ applied: false, before: [MONDAY], after: [{ weekday: 1, opensMin: 480, closesMin: 720 }] })
    expect(sent.map((r) => r.method)).toEqual(['GET'])
    await call('set_hours', { hours: { tue: [{ open: '08:00', close: '12:00' }] }, confirm: true })
    expect(sent.at(-1)).toEqual({ method: 'POST', path: '/api/agent/api-calls', body: { method: 'PUT', path: '/api/agent/booking/hours', body: { rows: [{ resourceId: null, weekday: 1, opensMin: 480, closesMin: 720 }] } } })
  })

  it('takes rows like the hosted server, and needs one of the two', async () => {
    const { sent, call } = await connect()
    await call('set_hours', { rows: [MONDAY], confirm: true })
    expect(sent[0]!.body.body).toEqual({ rows: [MONDAY] })
    expect((await call('set_hours', { confirm: true })).isError).toBe(true)
    expect(sent).toHaveLength(1)
  })
})

describe('haszno_booking_add_closure', () => {
  it('sends a note, a last day, and the shorter hours of an open day', async () => {
    const { sent, call } = await connect()
    await call('add_closure', { date: '2027-01-02', dateTo: '2027-01-04', note: 'Szabadság', resourceId: 3 })
    await call('add_closure', { date: '2027-01-05', closed: false, opensMin: 540, closesMin: 720 })
    expect(sent.map((r) => r.body)).toEqual([
      { date: '2027-01-02', dateTo: '2027-01-04', note: 'Szabadság', resourceId: 3 },
      { date: '2027-01-05', closed: false, opensMin: 540, closesMin: 720 },
    ])
  })

  it('never closes a whole day when only part of it was meant', async () => {
    const { sent, call } = await connect()
    expect((await call('add_closure', { date: '2027-01-05', opensMin: 540, closesMin: 720 })).isError).toBe(true)
    expect((await call('add_closure', { date: '2027-01-05', closed: false })).isError).toBe(true)
    expect((await call('add_closure', { date: '2027-01-05', startTime: '12:00', endTime: '13:00' })).isError).toBe(true)
    expect(sent).toHaveLength(0)
  })
})

it('marks updates, replacements, deletions and publishing as destructive writes', async () => {
  const { client } = await connect()
  const { tools } = await client.listTools()
  const destructive = tools.filter((t) => t.annotations?.destructiveHint === true)
  expect(destructive.map((t) => t.name.replace('haszno_booking_', '')).sort()).toEqual([
    'add_closure', 'apply_setup', 'delete_resource', 'delete_service', 'publish', 'set_hours', 'set_theme', 'upsert_resource', 'upsert_service',
  ])
  expect(destructive.every((t) => t.annotations?.readOnlyHint === false)).toBe(true)
  expect(tools.every((t) => t.annotations?.destructiveHint !== undefined)).toBe(true)
})
