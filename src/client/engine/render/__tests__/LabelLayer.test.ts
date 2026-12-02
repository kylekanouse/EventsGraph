import { describe, it, expect, vi } from 'vitest'
import { Vector3 } from 'three'

vi.mock('three-spritetext', async () => {
  const { Object3D } = await import('three')
  class FakeSpriteText extends Object3D {
    text: string
    color: string = ''
    textHeight: number = 0
    material = { map: undefined, dispose: () => {} }
    constructor(text: string) { super(); this.text = text }
  }
  return { default: FakeSpriteText }
})

import LabelLayer, { labelScale } from '../LabelLayer'
import SceneStore from '../../scene/SceneStore'
import { createDefaultEncoding } from '../defaultEncoding'

const setup = (count: number) => {
  const store = new SceneStore(createDefaultEncoding())
  store.applySnapshot({ nodes: Array.from({ length: count }, (_, i) => ({ id: 'n' + i, label: 'N' + i })), links: [] })
  const positions = new Float32Array(store.nodeCapacity * 3)
  for (let i = 0; i < count; i++) { positions[i * 3] = i * 10 }
  return { store, positions }
}

const shown = (layer: LabelLayer): string[] =>
  layer.group.children.filter((c: any) => c.visible).map((c: any) => c.text)

describe('LabelLayer', () => {

  it('labels at most its budget, nearest the camera first', () => {
    const { store, positions } = setup(20)
    const layer = new LabelLayer(5)

    layer.sync(store, positions, undefined, new Vector3(0, 0, 0), 0)

    expect(shown(layer)).toEqual(['N0', 'N1', 'N2', 'N3', 'N4'])
  })

  it('puts the hovered and active nodes ahead of nearer ones', () => {
    const { store, positions } = setup(20)
    const layer = new LabelLayer(3)
    store.setState('n15', 'active')

    layer.sync(store, positions, store.slotOf('n19'), new Vector3(0, 0, 0), 0)

    expect(shown(layer)).toEqual(['N19', 'N15', 'N0'])
  })

  it('skips hidden and unlabelled nodes, and hides spare sprites', () => {
    const { store, positions } = setup(4)
    const layer = new LabelLayer(4)
    layer.sync(store, positions, undefined, new Vector3(), 0)
    expect(shown(layer)).toHaveLength(4)

    store.setState('n0', 'hidden')
    store.applyDelta({ upsertNodes: [{ id: 'n1' }] })
    layer.invalidate()
    layer.sync(store, positions, undefined, new Vector3(), 1)

    expect(shown(layer)).toEqual(['N2', 'N3'])
  })

  it('keeps emphasised nodes labelled ahead of nearer ones, most emphasised first', () => {
    const { store, positions } = setup(20)
    store.nodeEmphasis[store.slotOf('n15') as number] = 1
    store.nodeEmphasis[store.slotOf('n19') as number] = 2
    const layer = new LabelLayer(4)
    layer.sync(store, positions, undefined, new Vector3(0, 0, 0), 0)
    expect(shown(layer)).toEqual(['N19', 'N15', 'N0', 'N1'])
  })

  // Looking straight down z from far off: one scene unit is a hundredth of half the screen's height.
  const flat = (x: number, y: number): [number, number] => [x / 100, y / 100]

  it('lets a label give way to a chosen one it would overlap on screen, and fills its room with the next nearest', () => {
    const { store, positions } = setup(6)
    ;[0, 1, 2, 30, 60, 90].forEach((x, i) => { positions[i * 3] = x })
    const layer = new LabelLayer(4)
    layer.sync(store, positions, undefined, new Vector3(0, 0, 0), 0, flat)
    expect(shown(layer)).toEqual(['N0', 'N3', 'N4', 'N5'])
  })

  it('keeps the hovered and active labels even where they overlap, and lets the others give way to them', () => {
    const { store, positions } = setup(4)
    ;[0, 1, 2, 3].forEach((x, i) => { positions[i * 3] = x })
    store.setState('n2', 'active')
    const layer = new LabelLayer(4)
    layer.sync(store, positions, store.slotOf('n3'), new Vector3(0, 0, 0), 0, flat)
    expect(shown(layer)).toEqual(['N3', 'N2'])
  })

  it('declutters nothing without a projection to screen', () => {
    const { store, positions } = setup(3)
    ;[0, 1, 2].forEach((x, i) => { positions[i * 3] = x })
    const layer = new LabelLayer(3)
    layer.sync(store, positions, undefined, new Vector3(0, 0, 0), 0)
    expect(shown(layer)).toEqual(['N0', 'N1', 'N2'])
  })
})

describe('labelScale', () => {
  it('keeps labels their size nearby and grows them in steps with distance, up to a limit', () => {
    expect([0, 150, 200, 300, 445, 600, 5000].map(labelScale)).toEqual([1, 1, 1.5, 2, 3, 4, 4])
  })
})
