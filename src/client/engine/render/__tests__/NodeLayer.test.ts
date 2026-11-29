// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'

HTMLCanvasElement.prototype.getContext = (() => null) as never

const { default: NodeLayer } = await import('../NodeLayer')
const { default: SceneStore } = await import('../../scene/SceneStore')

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
})
