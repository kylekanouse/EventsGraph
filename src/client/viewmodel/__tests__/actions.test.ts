import { describe, it, expect, vi } from 'vitest'
import { ActionDescriptor, RunActionAnswer, RunActionRequest } from '../../../contract'
import ActionClient, { availableActions, canDescribe, resolveNavigate } from '../actions'
import { Scheduler } from '../store'

const declared: ActionDescriptor[] = [
  { id: 'describe', label: 'Describe', target: 'node', effect: 'read', result: 'details', match: { kind: 'service' } },
  { id: 'expand', label: 'Expand', target: 'node', effect: 'read', result: 'delta', match: { kind: 'service' } },
  { id: 'restart', label: 'Restart', target: 'node', effect: 'write', result: 'message', confirm: 'Restarts it' },
  { id: 'dashboard', label: 'Dashboard', target: 'node', effect: 'navigate', url: 'https://dash.example.com/s/{id}?owner={attrs.owner}' },
  { id: 'trace', label: 'Trace', target: 'link', effect: 'read', result: 'message' },
]

const svc = { id: 'svc 7', kind: 'service', attrs: { owner: 'team/1' } }

describe('available actions', () => {

  it('offers matching reads and resolved links, not describe or writes', () => {
    expect(availableActions(declared, { node: 'svc 7' }, svc)).toEqual([
      { id: 'expand', label: 'Expand', effect: 'read' },
      { id: 'dashboard', label: 'Dashboard', effect: 'navigate', url: 'https://dash.example.com/s/svc%207?owner=team%2F1' },
    ])
    expect(availableActions(declared, { node: 'db' }, { id: 'db', kind: 'database' }).map((a) => a.id)).toEqual(['dashboard'])
    expect(availableActions(declared, { link: { source: 'a', target: 'b' } }, { source: 'a', target: 'b' }).map((a) => a.id)).toEqual(['trace'])
    expect(canDescribe(declared, { node: 'svc 7' }, svc)).toBe(true)
    expect(canDescribe(declared, { node: 'db' }, { id: 'db' })).toBe(false)
    expect(resolveNavigate(declared[1], svc)).toBeUndefined()
  })
})

describe('ActionClient', () => {

  const clock = () => {
    let now = 0
    const scheduler: Scheduler = { now: () => now, setTimeout: () => 0, clearTimeout: () => {} }
    return { scheduler, advance: (ms: number) => { now += ms } }
  }

  it('describes an entity once, again when it changes or 30 s pass, and keeps the failure reason', async () => {
    const { scheduler, advance } = clock()
    const send = vi.fn(async (_r: RunActionRequest): Promise<RunActionAnswer> => ({ ok: true, result: { type: 'details', details: { sections: [] } } }))
    const client = new ActionClient(send, scheduler)
    client.describe('f', { node: 'svc 7' }, svc)
    client.describe('f', { node: 'svc 7' }, svc)
    await Promise.resolve(); await Promise.resolve()
    expect(send).toHaveBeenCalledTimes(1)
    expect(send.mock.calls[0][0]).toEqual({ feed: 'f', action: 'describe', target: { node: 'svc 7' }, params: {} })
    expect(client.store.get().described['node:svc 7']).toMatchObject({ status: 'done', details: { sections: [] } })
    client.describe('f', { node: 'svc 7' }, { ...svc, attrs: { owner: 'team-2' } })
    advance(31000)
    client.describe('f', { node: 'svc 7' }, { ...svc, attrs: { owner: 'team-2' } })
    expect(send).toHaveBeenCalledTimes(2)
    await Promise.resolve(); await Promise.resolve()
    advance(31000)
    send.mockResolvedValueOnce({ ok: false, reason: 'not allowed' })
    client.describe('f', { node: 'svc 7' }, { ...svc, attrs: { owner: 'team-2' } })
    await Promise.resolve(); await Promise.resolve()
    expect(client.store.get().described['node:svc 7']).toMatchObject({ status: 'failed', reason: 'not allowed' })
  })

  it('turns answers into notes or details, and tracks what is running', async () => {
    let finish: (answer: RunActionAnswer) => void = () => {}
    const client = new ActionClient(() => new Promise((resolve) => { finish = resolve }), clock().scheduler)
    const pending = client.run('f', 'expand', { node: 'svc 7' })
    expect(client.store.get().running).toEqual({ 'node:svc 7': 'expand' })
    finish({ ok: true, result: { type: 'delta', changed: 6 } })
    expect(await pending).toEqual({ ok: true, text: '6 changes added to the scene' })
    expect(client.store.get().running).toEqual({})
  })
})
