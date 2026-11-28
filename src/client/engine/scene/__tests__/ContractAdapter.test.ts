import { describe, it, expect } from 'vitest'
import { activityFromContract, deltaFromContract, snapshotFromContract } from '../ContractAdapter'
import { CONTRACT_VERSION, validateDelta } from '../../../../contract'
import { Id } from '../SceneRenderer'

const envelope = { contractVersion: CONTRACT_VERSION, feed: 'f', seq: 3 }

describe('ContractAdapter', () => {

  it('keeps the feed position and every contract field of a snapshot', () => {
    const snapshot = snapshotFromContract({
      ...envelope, type: 'snapshot',
      graph: { nodes: [{ id: 'a', label: 'A', kind: 'user', attrs: { load: 2 } }], links: [{ source: 'a', target: 'a', kind: 'self' }] },
    })
    expect(snapshot).toMatchObject({ feed: 'f', seq: 3 })
    expect(snapshot.nodes[0]).toMatchObject({ id: 'a', label: 'A', kind: 'user', attrs: { load: 2 } })
    expect(snapshot.links[0]).toMatchObject({ source: 'a', target: 'a', kind: 'self' })
  })

  it('keeps removals in a delta', () => {
    const delta = deltaFromContract({ ...envelope, type: 'delta', delta: { removeNodes: ['a'], removeLinks: [{ source: 'a', target: 'b' }] } })
    expect(delta).toMatchObject({ feed: 'f', seq: 3, removeNodes: ['a'], removeLinks: [{ source: 'a', target: 'b' }] })
    expect(delta.upsertNodes).toBeUndefined()
  })

  it('maps an activity on a node', () => {
    expect(activityFromContract({ id: 'x', at: '2026-11-28T00:00:00Z', kind: 'ping', node: 'a', magnitude: 2 }))
      .toMatchObject({ id: 'x', kind: 'ping', node: 'a', magnitude: 2 })
  })
})

describe('validateDelta', () => {

  const live = (id: Id): boolean => ['a', 'b'].includes(id)

  it('accepts links between live and upserted nodes', () => {
    expect(validateDelta({ upsertNodes: [{ id: 'c' }], upsertLinks: [{ source: 'c', target: 'a' }] }, live)).toBeUndefined()
  })

  it('rejects links to unknown or removed nodes, and nodes both removed and upserted', () => {
    expect(validateDelta({ upsertLinks: [{ source: 'a', target: 'z' }] }, live)).toMatch(/unknown target node z/)
    expect(validateDelta({ removeNodes: ['a'], upsertLinks: [{ source: 'a', target: 'b' }] }, live)).toMatch(/unknown source node a/)
    expect(validateDelta({ removeNodes: ['a'], upsertNodes: [{ id: 'a' }] }, live)).toMatch(/both removed and upserted/)
  })
})
