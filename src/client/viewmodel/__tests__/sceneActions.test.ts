import { describe, expect, it } from 'vitest'
import { Intent, RunIntentRequest } from '../../../contract'
import ActionClient, { ConfirmPort, sceneActions } from '../actions'
import { layerRows } from '../paging'
import { NO_VIEWS } from '../views'

const scene = (intent: string, label: string, params?: Intent['params']): Intent => ({ intent, label, target: 'scene', effect: 'read', result: 'message', ...(params ? { params } : {}) })

const INTENTS: Intent[] = [
  scene('zeta', 'Go'),
  { intent: 'factor', label: 'Factor', target: 'node', effect: 'read', result: 'details' },
  scene('alpha', 'Rate', { type: 'object', properties: { rate: { type: 'integer', title: 'Per second', enum: [1, 5] } }, required: ['rate'] }),
  scene('free', 'Free text', { type: 'object', properties: { text: { type: 'string' } } }),
  scene('two', 'Two', { type: 'object', properties: { a: { type: 'integer', enum: [1] }, b: { type: 'integer', enum: [2] } } }),
  { intent: 'open', label: 'Open', target: 'scene', effect: 'navigate', url: 'https://example.com/' },
  { intent: 'purge', label: 'Purge', target: 'scene', effect: 'write', result: 'message', confirm: 'Purge everything?' },
]

const unused: ConfirmPort = { confirm: async () => ({ ok: false, reason: 'unused' }), cancel: () => {} }

describe('scene actions', () => {

  it('offer every scene read and write in declaration order: a button with no params, a menu for one enumeration, a form for others', () => {
    expect(sceneActions(INTENTS)).toEqual([
      { id: 'zeta', label: 'Go', effect: 'read' },
      { id: 'alpha', label: 'Rate', effect: 'read', param: { name: 'rate', title: 'Per second', options: [1, 5] } },
      { id: 'free', label: 'Free text', effect: 'read', params: INTENTS[3].params },
      { id: 'two', label: 'Two', effect: 'read', params: INTENTS[4].params },
      { id: 'purge', label: 'Purge', effect: 'write' },
    ])
    expect(sceneActions(undefined)).toEqual([])
  })

  it('run on the whole scene with their params, and say what came back', async () => {
    const sent: RunIntentRequest[] = []
    const client = new ActionClient(async (request) => { sent.push(request); return { ok: true, result: { type: 'message', text: 'Paused at step 3 of 10.' } } }, unused)
    expect(await client.runScene('f1', 'alpha', { rate: 5 })).toEqual({ ok: true, text: 'Paused at step 3 of 10.' })
    expect(sent).toEqual([{ feed: 'f1', intent: 'alpha', target: { scene: true }, params: { rate: 5 } }])
    expect(client.store.get().running).toEqual({})
    const refused = new ActionClient(async () => ({ ok: false, reason: 'Open this context in this feed first.' }), unused)
    expect(await refused.runScene('f1', 'zeta', {})).toEqual({ ok: false, reason: 'Open this context in this feed first.' })
  })

  it('appear on the headset\'s Layers page, one row per value of an enumerated one, others to open on desktop, and writes to confirm on desktop', () => {
    const rows = layerRows([], NO_VIEWS, [], undefined, sceneActions(INTENTS))
    expect(rows.map((row) => [row.label, row.value, row.command])).toEqual([
      ['Scene: Go', 'run', { kind: 'scene', intent: 'zeta', params: {} }],
      ['Scene: Rate', 'Per second 1', { kind: 'scene', intent: 'alpha', params: { rate: 1 } }],
      ['Scene: Rate', 'Per second 5', { kind: 'scene', intent: 'alpha', params: { rate: 5 } }],
      ['Scene: Free text', 'open on desktop', undefined],
      ['Scene: Two', 'open on desktop', undefined],
      ['Scene: Purge', 'confirm on desktop', undefined],
    ])
  })
})
