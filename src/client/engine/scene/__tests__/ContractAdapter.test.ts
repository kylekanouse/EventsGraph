import { describe, it, expect } from 'vitest'
import { LinearAssociation, activityFromV1, deltaFromV1, snapshotFromV1 } from '../ContractAdapter'
import { validateDelta } from '../../../../contract'
import { Id } from '../SceneRenderer'

const sceneOf = (ids: Id[]) => ({
  size: ids.length,
  has: (id: Id): boolean => ids.includes(id),
  firstId: (): Id | undefined => ids[0],
})

describe('ContractAdapter (v1)', () => {

  it('maps v1 nodes, turning type into kind and ids into strings', () => {
    const snapshot = snapshotFromV1({
      nodes: [{ id: 7, label: 'Seven', type: 'user', group: 2, val: 3, desc: '', icon: '', url: 'https://x' }],
      links: [],
    })

    expect(snapshot.nodes).toEqual([{
      id: '7', label: 'Seven', kind: 'user', group: 2, val: 3, color: undefined, icon: undefined, desc: undefined, url: 'https://x',
    }])
  })

  it('accepts link endpoints as ids or as resolved node objects, and drops links without both', () => {
    const snapshot = snapshotFromV1({
      nodes: [{ id: 'a' }, { id: 'b' }],
      links: [
        { source: 'a', target: 'b', label: 'ab' },
        { source: { id: 'b' }, target: { id: 'a' } },
        { source: 'a' },
      ],
    })

    expect(snapshot.links.map((l) => [l.source, l.target])).toEqual([['a', 'b'], ['b', 'a']])
    expect(snapshot.links[0].label).toBe('ab')
  })

  it('skips nodes without an id', () => {
    expect(snapshotFromV1({ nodes: [{ label: 'x' }, { id: 'a' }], links: [] }).nodes.map((n) => n.id)).toEqual(['a'])
  })

  it('turns a v1 graph increment into upserts', () => {
    const delta = deltaFromV1({ nodes: [{ id: 'a' }], links: [{ source: 'a', target: 'b' }] })
    expect(delta.upsertNodes?.map((n) => n.id)).toEqual(['a'])
    expect(delta.upsertLinks?.map((l) => l.target)).toEqual(['b'])
    expect(delta.removeNodes).toBeUndefined()
  })

  it('maps a v1 event to an activity on its link', () => {
    const activity = activityFromV1({ id: 'e1', action: 'post', category: 'tweet', source: 'a', target: 'b', val: 4 })
    expect(activity).toEqual({ id: 'e1', kind: 'tweet', source: 'a', target: 'b', magnitude: 4, label: undefined })
  })

  it('gives an event without an id a stable one from its endpoints and timestamp', () => {
    const activity = activityFromV1({ action: 'x', source: 'a', target: 'b', timestamp: 42 })
    expect(activity.id).toBe('v1:42:a→b')
  })
})

describe('LinearAssociation', () => {

  it('does nothing while the scene is empty', () => {
    const chain = new LinearAssociation()
    const delta = { upsertNodes: [{ id: 'x' }] }
    expect(chain.link(delta, sceneOf([]))).toBe(delta)
  })

  it('links each batch\'s first node to the previous batch\'s first node', () => {
    const chain = new LinearAssociation()

    const first = chain.link({ upsertNodes: [{ id: 'x' }, { id: 'y' }] }, sceneOf(['root', 'other']))
    expect(first.upsertLinks).toEqual([{ source: 'x', target: 'root', label: undefined, val: 0 }])

    const second = chain.link({ upsertNodes: [{ id: 'z' }] }, sceneOf(['root', 'other', 'x', 'y']))
    expect(second.upsertLinks?.[0]).toMatchObject({ source: 'z', target: 'x' })
  })

  it('prefers a root node that exists', () => {
    const chain = new LinearAssociation()
    expect(chain.link({ upsertNodes: [{ id: 'x' }] }, sceneOf(['a', 'b']), 'b').upsertLinks?.[0].target).toBe('b')
  })

  it('reseeds when the remembered node is gone', () => {
    const chain = new LinearAssociation()
    chain.link({ upsertNodes: [{ id: 'x' }] }, sceneOf(['a']))

    const after = chain.link({ upsertNodes: [{ id: 'y' }] }, sceneOf(['fresh']))
    expect(after.upsertLinks?.[0].target).toBe('fresh')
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
