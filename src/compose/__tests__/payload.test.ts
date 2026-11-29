import { describe, expect, it } from 'vitest'
import { DEFAULT_LIMITS } from '../../contract'
import { checkPayload } from '../policy/payload'
import { PAYLOAD_FIXTURES } from './payloadFixtures'

describe('checkPayload, the shared check', () => {
  PAYLOAD_FIXTURES.forEach(({ name, raw, accepted, nodeUrl }) => {
    it(name, () => {
      const checked = checkPayload(raw, DEFAULT_LIMITS)
      expect(checked.ok).toBe(accepted)
      if (checked.ok && checked.payload.type === 'snapshot') { expect(checked.payload.graph.nodes[0].url).toBe(nodeUrl) }
    })
  })

  it('applies a field policy when given one', () => {
    const checked = checkPayload({ type: 'snapshot', graph: { nodes: [{ id: 'a', attrs: { keep: 1, drop: 2 } }], links: [] } }, DEFAULT_LIMITS, { node: ['keep'] })
    expect(checked.ok && checked.payload.type === 'snapshot' && checked.payload.graph.nodes[0].attrs).toEqual({ keep: 1 })
  })
})
