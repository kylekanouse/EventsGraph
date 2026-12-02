import { describe, expect, it } from 'vitest'
import type { LineSegments } from 'three'
import LinkLayer from '../LinkLayer'
import SceneStore from '../../scene/SceneStore'

const setup = () => {
  const store = new SceneStore({ node: () => ({ size: 2, color: [1, 1, 1] }), link: (link) => ({ color: link.kind === 'near' ? [0, 0, 1] : [0, 1, 0] }) })
  store.applySnapshot({ nodes: [{ id: 'a' }, { id: 'b' }], links: [{ source: 'a', target: 'b', kind: 'in', kinds: ['in', 'near'] }] })
  const positions = new Float32Array(store.nodeCapacity * 3)
  positions.set([10, 0, 0], (store.slotOf('b') as number) * 3)
  let lines: LineSegments | undefined
  const layer = new LinkLayer({ add: (o) => { lines = o } })
  const strand = (i: number): number[] => {
    const slot = store.linkSlotOf('a→b') as number
    return Array.from((lines?.geometry.getAttribute('position').array as Float32Array).slice((slot * 2 + i) * 6, (slot * 2 + i) * 6 + 6)).map((v) => Math.round(v * 1000) / 1000 + 0)
  }
  const colour = (i: number): number[] => {
    const slot = store.linkSlotOf('a→b') as number
    return Array.from((lines?.geometry.getAttribute('color').array as Float32Array).slice((slot * 2 + i) * 6, (slot * 2 + i) * 6 + 3))
  }
  return { store, positions, layer, strand, colour }
}

describe('LinkLayer strands', () => {

  it('spread across the line of sight, centred on the link, each in its own colour', () => {
    const { store, positions, layer, strand, colour } = setup()
    layer.sync(store, positions, true, { x: 5, y: 0, z: 100 })
    expect(strand(0)).toEqual([0, -0.6, 0, 10, -0.6, 0])
    expect(strand(1)).toEqual([0, 0.6, 0, 10, 0.6, 0])
    expect([colour(0), colour(1)]).toEqual([[0, 1, 0], [0, 0, 1]])
  })

  it('spread level with the floor without a camera, or when the link is seen end on', () => {
    const { store, positions, layer, strand } = setup()
    layer.sync(store, positions, true)
    expect(strand(0)).toEqual([0, 0, -0.6, 10, 0, -0.6])
    layer.sync(store, positions, true, { x: -50, y: 0, z: 0 })
    expect(strand(0)).toEqual([0, 0, -0.6, 10, 0, -0.6])
  })

  it('leave a hidden strand undrawn', () => {
    const { store, positions, layer, strand } = setup()
    store.setLinkHidden('a→b', [true, false])
    layer.sync(store, positions, true)
    expect(strand(0)).toEqual([0, 0, 0, 0, 0, 0])
    expect(strand(1).some((v) => v !== 0)).toBe(true)
  })
})
