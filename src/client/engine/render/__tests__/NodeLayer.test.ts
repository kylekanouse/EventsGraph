// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'

HTMLCanvasElement.prototype.getContext = (() => null) as never

const { default: NodeLayer, ACTIVE_SCALE, HALO_EXTENT } = await import('../NodeLayer')
const { default: SceneStore, packMark, unpackMark } = await import('../../scene/SceneStore')

describe('NodeLayer', () => {

  it("writes each node's outline colour and style per slot, and clears it when the node goes", () => {
    const store = new SceneStore({
      node: (node) => ({ size: 1, color: [1, 1, 1], ...(node.id === 'down' ? { outline: { color: [1, 0, 0] as [number, number, number], style: 'double' as const }, emphasis: 2 } : {}) }),
      link: () => ({ color: [1, 1, 1] }),
    })
    store.applySnapshot({ nodes: [{ id: 'ok' }, { id: 'down' }], links: [] })
    const layer = new NodeLayer()
    layer.sync(store, new Float32Array(store.nodeCapacity * 3), undefined, true)
    const down = store.slotOf('down') as number, ok = store.slotOf('ok') as number
    expect(layer.outlineAt(down)).toEqual([1, 0, 0, 2])
    expect(layer.outlineAt(ok)).toEqual([0, 0, 0, 0])
    expect(layer.drawCalls).toBe(1)
    store.applyDelta({ removeNodes: ['down'] })
    expect(Array.from(store.nodeOutline.subarray(down * 4, down * 4 + 4))).toEqual([0, 0, 0, 0])
    expect(store.nodeEmphasis[down]).toBe(0)
  })

  it('draws a selected node in its own colour, larger, with a halo in the focus colour outside its edge', () => {
    const store = new SceneStore({ node: () => ({ size: 2, color: [0.2, 0.4, 0.6] }), link: () => ({ color: [1, 1, 1] }) })
    store.applySnapshot({ nodes: [{ id: 'a' }, { id: 'b' }], links: [] })
    const layer = new NodeLayer({ focus: [1, 0, 1] })
    const a = store.slotOf('a') as number, b = store.slotOf('b') as number
    store.setState('a', 'active')
    layer.sync(store, new Float32Array(store.nodeCapacity * 3), undefined, true)
    expect(layer.haloAt(a)).toBe(1)
    expect(layer.haloAt(b)).toBe(0)
    expect(layer.colorAt(a).map((c) => c.toFixed(3))).toEqual(['0.200', '0.400', '0.600'])
    expect(layer.scaleAt(a)).toBeCloseTo(2 * ACTIVE_SCALE * HALO_EXTENT)
    expect(layer.scaleAt(b)).toBe(2)
    store.setState('a', 'default')
    layer.sync(store, new Float32Array(store.nodeCapacity * 3), undefined, true)
    expect(layer.haloAt(a)).toBe(0)
  })

  it('writes each node\'s band marks by position and its unfilled core, and clears them when the node goes', () => {
    const store = new SceneStore({
      node: (node) => ({ size: 1, color: [1, 1, 1], ...(node.id === 'marked' ? { band: [[1, 0, 0] as [number, number, number], undefined, undefined, [0, 0, 1] as [number, number, number]], coreOutline: 'unfilled' as const } : {}) }),
      link: () => ({ color: [1, 1, 1] }),
    })
    store.applySnapshot({ nodes: [{ id: 'plain' }, { id: 'marked' }], links: [] })
    const layer = new NodeLayer()
    layer.sync(store, new Float32Array(store.nodeCapacity * 3), undefined, true)
    const marked = store.slotOf('marked') as number, plain = store.slotOf('plain') as number
    expect(layer.bandAt(marked).map((packed) => unpackMark(packed))).toEqual([[1, 0, 0], undefined, undefined, [0, 0, 1]])
    expect(layer.bandAt(plain)).toEqual([0, 0, 0, 0])
    expect([layer.hollowAt(marked), layer.hollowAt(plain)]).toEqual([1, 0])
    store.applyDelta({ removeNodes: ['marked'] })
    expect([...store.nodeBand.subarray(marked * 4, marked * 4 + 4), store.nodeHollow[marked]]).toEqual([0, 0, 0, 0, 0])
  })

  it('packs a mark into a small exact integer, six bits a channel', () => {
    const packed = packMark([0.5, 0.25, 1])
    expect(Number.isInteger(packed) && packed < 2 ** 18).toBe(true)
    unpackMark(packed)?.forEach((c, i) => expect(Math.abs(c - [0.5, 0.25, 1][i])).toBeLessThanOrEqual(0.5 / 63))
    expect(unpackMark(0)).toBeUndefined()
  })
})
