import { describe, it, expect } from 'vitest'
import { semanticEncoding } from '../semanticEncoding'
import { createDefaultEncoding } from '../../engine/render/defaultEncoding'
import Semantics from '../../viewmodel/Semantics'

const semantics = new Semantics({
  id: 'c', label: 'C', streamable: true, params: { type: 'object', properties: {} },
  fields: { node: [{ key: 'status', role: 'health', health: { degraded: 'warning', down: 'critical', idle: 'inactive' } }] },
  kinds: { activity: [{ kind: 'fault', outcome: 'error' }] },
})

describe('semanticEncoding', () => {

  const encoding = semanticEncoding(createDefaultEncoding(), semantics)

  it('rings and emphasises unhealthy nodes, a second cue per state, and dims inactive ones', () => {
    expect(encoding.node({ id: 'a', attrs: { status: 'down' } })).toMatchObject({ outline: { style: 'double' }, emphasis: 2 })
    expect(encoding.node({ id: 'a', attrs: { status: 'degraded' } })).toMatchObject({ outline: { style: 'single' }, emphasis: 1 })
    expect(encoding.node({ id: 'a' })).toMatchObject({ outline: { style: 'dashed' } })
    const ok = encoding.node({ id: 'a', attrs: { status: 'ok' } })
    expect(ok.outline).toBeUndefined()
    expect(ok.emphasis).toBeUndefined()
    const base = createDefaultEncoding(), plain = base.node({ id: 'a', group: 1 })
    const idle = semanticEncoding(base, semantics).node({ id: 'a', group: 1, attrs: { status: 'idle' } })
    expect(idle.color[0]).toBeCloseTo(plain.color[0] * 0.35)
  })

  it('leaves nodes alone when no health field is declared, and draws error outcomes as diamonds', () => {
    expect(semanticEncoding(createDefaultEncoding(), Semantics.empty).node({ id: 'a', attrs: { status: 'down' } }).outline).toBeUndefined()
    const context = { color: [1, 1, 1] as [number, number, number], size: 1, onNode: true }
    expect(encoding.activity({ id: 'x', kind: 'fault', node: 'a' }, context).shape).toBe('diamond')
    expect(encoding.activity({ id: 'x', kind: 'request', node: 'a', outcome: 'error' }, context).shape).toBe('diamond')
    expect(encoding.activity({ id: 'x', kind: 'request', node: 'a' }, context).shape).toBeUndefined()
  })
})
