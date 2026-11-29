import { describe, expect, it } from 'vitest'
import { Manifest, Payload } from '../../../contract'
import OracleRegistry from '../OracleRegistry'
import { defineOracle } from '../inprocess/defineOracle'
import { withOntology } from '../effectiveManifest'
import { effectiveOntology } from '../../../compose/ontology'

const context = (id: string, label: string, color: string) => ({
  id, label: id, streamable: false,
  params: { type: 'object' as const, properties: {} },
  kinds: { node: [{ kind: 'Quake', label }] },
  encoding: { nodes: [{ match: { kind: 'Quake' }, color }] },
})

const first: Manifest = { contractVersion: '3', oracle: { id: 'first', label: 'First' }, contexts: [context('live', 'Earthquake', '#e3b341')] }
const second: Manifest = { contractVersion: '3', oracle: { id: 'second', label: 'Second' }, contexts: [context('feed', 'Tremor', '#ffffff')] }

describe('ontology precedence in the served manifests', () => {

  it('gives two contexts declaring the same type one label, layer default and look', () => {
    const ontology = effectiveOntology([first, second], { version: '1.0.0', entities: [{ type: 'Quake', key: ['id'], plural: 'Seismic events', layer: { hidden: true } }] })
    const served = [first, second].map((manifest) => withOntology(manifest, ontology).contexts[0])
    served.forEach((ctx) => {
      expect(ctx.kinds?.node).toEqual([{ kind: 'Quake', label: 'Earthquake', plural: 'Seismic events', hidden: true }])
      expect(ctx.encoding?.nodes?.at(-1)).toEqual({ match: { kind: 'Quake' }, color: '#e3b341' })
    })
  })

  it('lists a context\'s own rule once when its type\'s look was taken from it', () => {
    const ontology = effectiveOntology([first, second], { version: '1.0.0', entities: [] })
    const [own, other] = [first, second].map((manifest) => withOntology(manifest, ontology).contexts[0])
    expect(own.encoding?.nodes).toEqual([{ match: { kind: 'Quake' }, color: '#e3b341' }])
    expect(other.encoding?.nodes).toEqual([{ match: { kind: 'Quake' }, color: '#ffffff' }, { match: { kind: 'Quake' }, color: '#e3b341' }])
  })

  it('leaves a context alone when the ontology has nothing on its kinds', () => {
    const bare: Manifest = { contractVersion: '2', oracle: { id: 'bare', label: 'Bare' }, contexts: [{ id: 'x', label: 'X', streamable: false, params: { type: 'object', properties: {} } }] }
    expect(withOntology(bare, effectiveOntology([bare]))).toEqual(bare)
  })
})

describe('retention', () => {

  it('bounds the occurrences a stream\'s snapshot carries to what their type retains', async () => {
    const now = Date.now()
    const activities = Array.from({ length: 30 }, (_v, i) => ({ id: `a${i}`, at: new Date(now - (30 - i) * 1000).toISOString(), kind: 'request', node: 'svc' }))
    const registry = new OracleRegistry(undefined, { version: '1.0.0', occurrences: [{ type: 'request', retain: { count: 10 } }] })
    registry.register(defineOracle({
      id: 'demo', label: 'Demo',
      contexts: [{ id: 'live', label: 'Live', streamable: true, open: (_params, sink) => { sink({ type: 'snapshot', graph: { nodes: [{ id: 'svc' }], links: [] }, activities }); return () => {} } }],
    }))
    const received: Payload[] = []
    await (await registry.prepare({ oracle: 'demo', context: 'live', params: {} })).start((payload) => received.push(payload))
    const snapshot = received[0]
    expect(snapshot.type === 'snapshot' && snapshot.activities?.map((a) => a.id)).toEqual(activities.slice(20).map((a) => a.id))
  })
})
