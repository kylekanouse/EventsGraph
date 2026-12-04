import { describe, it, expect, vi } from 'vitest'
import { ActionResult, RunIntentAnswer } from '../../../contract'
import Session, { ActionRunner, FeedOpener } from '../Session'

const opener: FeedOpener = {
  prepare: async () => ({
    start: async (sink) => { sink({ type: 'snapshot', graph: { nodes: [{ id: 'svc' }], links: [] } }); return () => {} },
  }),
}

const runner = (effect: 'read' | 'write', run: (signal?: AbortSignal, options?: { idempotencyKey?: string }) => Promise<ActionResult> = async () => ({ type: 'message', text: 'done' })) => {
  const spy = vi.fn(run)
  const actions: ActionRunner = { prepareAction: async () => ({ effect, ...(effect === 'write' ? { confirm: 'Restarts svc' } : {}), run: spy }) }
  return { actions, run: spy }
}

const setup = async (options: ConstructorParameters<typeof Session>[1] = {}) => {
  let clock = 1000, count = 0
  const session = new Session('s', { now: () => clock, token: () => `t${++count}`, ...options })
  const sub = await session.open({ oracle: 'o', context: 'c', params: {} }, opener)
  const ask = (actions: ActionRunner, by: 'viewer' | 'agent' | 'assistant' = 'viewer') =>
    new Promise<RunIntentAnswer>((resolve) => { void session.runIntent({ feed: sub?.feed as string, intent: 'restart', target: { node: 'svc' }, params: {} }, actions, resolve, by) })
  const confirm = (token: string, on: Session = session) => new Promise<RunIntentAnswer>((resolve) => { void on.confirmIntent(token, resolve) })
  return { session, sub, ask, confirm, tick: (ms: number) => { clock += ms } }
}

describe('a write behind a confirmation', () => {

  it('answers with the text and a token, and runs nothing until the token comes back', async () => {
    const { ask, confirm } = await setup()
    const { actions, run } = runner('write')
    expect(await ask(actions)).toEqual({ ok: true, result: { type: 'confirm', token: 't1', text: 'Restarts svc', expiresAt: new Date(61000).toISOString() } })
    expect(run).not.toHaveBeenCalled()
    expect(await confirm('t1')).toEqual({ ok: true, result: { type: 'message', text: 'done' } })
    expect(run).toHaveBeenCalledTimes(1)
    expect(run.mock.calls[0][1]).toEqual({ idempotencyKey: 't2' })
  })

  it('runs a read straight away, with no token and no idempotency key', async () => {
    const { ask } = await setup()
    const { actions, run } = runner('read')
    expect(await ask(actions)).toEqual({ ok: true, result: { type: 'message', text: 'done' } })
    expect(run.mock.calls[0][1]).toEqual({})
  })

  it('refuses a token used once already, so a retried confirmation never runs the write twice', async () => {
    const { ask, confirm } = await setup()
    const { actions, run } = runner('write')
    await ask(actions)
    await confirm('t1')
    expect(await confirm('t1')).toEqual({ ok: false, reason: 'no write is waiting for that confirmation' })
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('refuses an expired token, and the token stays spent', async () => {
    const { ask, confirm, tick } = await setup({ confirmTtlMs: 5000 })
    const { actions, run } = runner('write')
    await ask(actions)
    tick(5001)
    expect(await confirm('t1')).toEqual({ ok: false, reason: 'the confirmation expired; ask again' })
    expect(await confirm('t1')).toEqual({ ok: false, reason: 'no write is waiting for that confirmation' })
    expect(run).not.toHaveBeenCalled()
  })

  it('refuses another session\'s token', async () => {
    const { ask } = await setup()
    const other = await setup()
    const { actions, run } = runner('write')
    await ask(actions)
    expect(await other.confirm('t1')).toEqual({ ok: false, reason: 'no write is waiting for that confirmation' })
    expect(run).not.toHaveBeenCalled()
  })

  it('keeps only the latest write waiting: asking again replaces the earlier token', async () => {
    const { ask, confirm } = await setup()
    const { actions, run } = runner('write')
    await ask(actions)
    expect(await ask(actions)).toMatchObject({ ok: true, result: { token: 't3' } })
    expect(await confirm('t1')).toEqual({ ok: false, reason: 'no write is waiting for that confirmation' })
    expect(await confirm('t3')).toMatchObject({ ok: true })
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('refuses a second write while one is still running, until the source has finished', async () => {
    const { ask, confirm } = await setup()
    let finish: (result: ActionResult) => void = () => {}
    const slow = runner('write', () => new Promise<ActionResult>((resolve) => { finish = resolve }))
    await ask(slow.actions)
    const first = confirm('t1')
    await ask(slow.actions)
    expect(await confirm('t3')).toEqual({ ok: false, reason: 'another write is still running' })
    finish({ type: 'message', text: 'done' })
    expect(await first).toMatchObject({ ok: true })
    await ask(slow.actions)
    const third = confirm('t5')
    finish({ type: 'message', text: 'again' })
    expect(await third).toEqual({ ok: true, result: { type: 'message', text: 'again' } })
  })

  it('refuses a confirmation once the feed has closed', async () => {
    const { session, sub, ask, confirm } = await setup()
    const { actions, run } = runner('write')
    await ask(actions)
    session.closeFeed(sub?.feed as string)
    expect(await confirm('t1')).toEqual({ ok: false, reason: 'that feed is no longer open' })
    expect(run).not.toHaveBeenCalled()
  })

  it('cancels a waiting write, and only with its own token', async () => {
    const { session, ask, confirm } = await setup()
    const { actions, run } = runner('write')
    await ask(actions)
    expect(session.cancelIntent('t9')).toBe(false)
    expect(session.cancelIntent('t1')).toBe(true)
    expect(await confirm('t1')).toEqual({ ok: false, reason: 'no write is waiting for that confirmation' })
    expect(run).not.toHaveBeenCalled()
  })
})
