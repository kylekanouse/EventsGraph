import { describe, it, expect, beforeEach } from 'vitest'
import SceneStore, { Encoder, MAX_STRANDS, NODE_LIVE } from '../SceneStore'
import { linkKey } from '../SceneRenderer'

const encoder: Encoder = {
  node: (node) => ({ size: node.val ?? 1, color: [1, 0, 0], icon: node.icon }),
  link: () => ({ color: [0, 1, 0] }),
}

describe('SceneStore', () => {

  let store: SceneStore

  beforeEach(() => { store = new SceneStore(encoder, 2) })

  it('maps each id to one live slot and frees it on removal', () => {
    store.applySnapshot({ nodes: [{ id: 'a' }, { id: 'b' }], links: [] })
    const a = store.slotOf('a') as number

    expect(store.slotOf('b')).not.toBe(a)
    expect(store.isLive(a)).toBe(true)

    store.applyDelta({ removeNodes: ['a'] })
    expect(store.slotOf('a')).toBeUndefined()
    expect(store.isLive(a)).toBe(false)

    store.applyDelta({ upsertNodes: [{ id: 'c' }] })
    expect(store.slotOf('c')).toBe(a)
  })

  it('removes a node\'s links with it, in the same apply', () => {
    store.applySnapshot({ nodes: [{ id: 'a' }, { id: 'b' }, { id: 'c' }], links: [{ source: 'a', target: 'b' }, { source: 'b', target: 'c' }] })

    const result = store.applyDelta({ removeNodes: ['b'] })

    expect(result.ok).toBe(true)
    expect(result.ok && result.changes.removedLinks.sort()).toEqual([linkKey('a', 'b'), linkKey('b', 'c')].sort())
    expect(store.linkCount).toBe(0)
    expect([...store.neighbours('a')]).toEqual([])
  })

  it('rejects a delta whole and leaves the store unchanged', () => {
    store.applySnapshot({ nodes: [{ id: 'a' }], links: [] })
    const version = store.version

    const result = store.applyDelta({ upsertNodes: [{ id: 'b' }], upsertLinks: [{ source: 'b', target: 'nowhere' }] })

    expect(result.ok).toBe(false)
    expect(store.slotOf('b')).toBeUndefined()
    expect(store.version).toBe(version)
  })

  it('grows its arrays by doubling and keeps existing data', () => {
    store.applySnapshot({ nodes: [{ id: 'a', val: 7 }, { id: 'b' }], links: [] })
    store.applyDelta({ upsertNodes: [{ id: 'c' }, { id: 'd' }, { id: 'e' }] })

    expect(store.nodeCapacity).toBe(8)
    expect(store.nodeSize[store.slotOf('a') as number]).toBe(7)
    expect(store.nodeFlags[store.slotOf('e') as number] & NODE_LIVE).toBe(NODE_LIVE)
  })

  it('keeps node state per slot and resets it when the slot is reused', () => {
    store.applySnapshot({ nodes: [{ id: 'a' }], links: [] })
    store.setState('a', 'active')
    expect(store.state(store.slotOf('a') as number)).toBe('active')

    store.applyDelta({ removeNodes: ['a'] })
    store.applyDelta({ upsertNodes: [{ id: 'b' }] })
    expect(store.state(store.slotOf('b') as number)).toBe('default')
  })

  it('counts both directions of a pair once as neighbours and keeps one when the other goes', () => {
    store.applySnapshot({ nodes: [{ id: 'a' }, { id: 'b' }], links: [{ source: 'a', target: 'b' }, { source: 'b', target: 'a' }] })
    expect([...store.neighbours('a')]).toEqual(['b'])

    store.applyDelta({ removeLinks: [{ source: 'a', target: 'b' }] })
    expect([...store.neighbours('a')]).toEqual(['b'])
  })

  it('increments the version once per applied snapshot or delta', () => {
    store.applySnapshot({ nodes: [{ id: 'a' }], links: [] })
    store.applyDelta({ upsertNodes: [{ id: 'b' }] })
    expect(store.version).toBe(2)
  })

  it('reports an updated node once, and drops links a later snapshot omits', () => {
    store.applySnapshot({ nodes: [{ id: 'a' }, { id: 'b' }], links: [{ source: 'a', target: 'b' }] })
    const applied = store.applySnapshot({ nodes: [{ id: 'a', label: 'A' }, { id: 'b' }], links: [] })

    expect(applied?.changes.updatedNodes.sort()).toEqual(['a', 'b'])
    expect(applied?.changes.removedLinks).toEqual([linkKey('a', 'b')])
    expect(store.node('a')?.label).toBe('A')
  })
})

describe('SceneStore upserts', () => {
  it('replaces a node\'s fields rather than merging them', () => {
    const store = new SceneStore(encoder)
    store.applySnapshot({ nodes: [{ id: 'a', label: 'A', desc: 'about' }], links: [] })
    store.applyDelta({ upsertNodes: [{ id: 'a', label: 'A2' }] })
    expect(store.node('a')?.label).toBe('A2')
    expect(store.node('a')?.desc).toBeUndefined()
  })

  it('encodes each relation type of a link as its own strand, with the shortest rest length', () => {
    const byKind: Encoder = {
      node: () => ({ size: 1, color: [1, 0, 0] }),
      link: (link) => link.kind === 'near' ? { color: [0, 0, 1], distance: 10 } : { color: [0, 1, 0], distance: 40 },
    }
    const strands = new SceneStore(byKind)
    strands.applySnapshot({ nodes: [{ id: 'a' }, { id: 'b' }], links: [{ source: 'a', target: 'b', kind: 'in', kinds: ['in', 'near'] }] })
    const slot = strands.linkSlotOf(linkKey('a', 'b')) as number
    expect(strands.linkStrands[slot]).toBe(2)
    expect(strands.strandStride).toBe(2)
    expect(Array.from(strands.linkStrandColor.slice(slot * MAX_STRANDS * 3, slot * MAX_STRANDS * 3 + 6))).toEqual([0, 1, 0, 0, 0, 1])
    expect(strands.distance(slot)).toBe(10)
  })

  it('hides strands one by one, and the link when every strand is hidden', () => {
    const store = new SceneStore(encoder)
    store.applySnapshot({ nodes: [{ id: 'a' }, { id: 'b' }], links: [{ source: 'a', target: 'b', kind: 'in', kinds: ['in', 'near'] }] })
    const key = linkKey('a', 'b'), slot = store.linkSlotOf(key) as number
    expect(store.setLinkHidden(key, [false, true])).toBe(true)
    expect([store.linkHidden[slot], store.linkStrandHidden[slot]]).toEqual([0, 2])
    expect(store.setLinkHidden(key, [false, true])).toBe(false)
    expect(store.setLinkHidden(key, [true, true])).toBe(true)
    expect(store.linkHidden[slot]).toBe(1)
    expect(store.setLinkHidden(key, false)).toBe(true)
    expect([store.linkHidden[slot], store.linkStrandHidden[slot]]).toEqual([0, 0])
  })
})
