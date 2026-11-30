import { describe, expect, it, vi } from 'vitest'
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

import ReferenceLayer from '../ReferenceLayer'

describe('ReferenceLayer', () => {

  it('draws each line set in one draw, a surface and labels, and shows each only within its distance range', () => {
    const layer = new ReferenceLayer()
    layer.set([
      { id: 'coast', kind: 'lines', segments: new Float32Array([0, 0, 0, 10, 0, 0, 10, 0, 0, 10, 10, 0]), color: [1, 1, 1], opacity: 0.5 },
      { id: 'near', kind: 'lines', segments: new Float32Array([0, 0, 0, 1, 0, 0]), color: [1, 1, 1], opacity: 0.5, distance: [0, 100] },
      { id: 'sea', kind: 'surface', shape: 'plane', centre: [0, -1, 0], size: [20, 10], color: [0, 0, 0.2], opacity: 0.5 },
      { id: 'names', kind: 'labels', labels: [{ text: 'A', position: [0, 0, 0] }] },
    ])
    expect(layer.group.children).toHaveLength(4)
    layer.sync(new Vector3(0, 0, 50))
    expect(layer.drawCalls).toBe(4)
    layer.sync(new Vector3(0, 0, 500))
    expect(layer.drawCalls).toBe(3)
    layer.set([])
    expect(layer.group.children).toHaveLength(0)
  })

  it('draws a fill between the surface and the lines, and dashes a line set that asks', () => {
    const layer = new ReferenceLayer()
    layer.set([
      { id: 'land', kind: 'fill', triangles: new Float32Array([0, 0, 0, 10, 0, 0, 0, 0, 10]), color: [0.1, 0.2, 0.1], opacity: 0.9 },
      { id: 'plates', kind: 'lines', segments: new Float32Array([0, 0, 0, 10, 0, 0, 10, 0, 0, 20, 0, 0]), color: [1, 0.4, 0.2], opacity: 0.8, dash: [2, 1] },
      { id: 'sea', kind: 'surface', shape: 'plane', centre: [0, -1, 0], size: [20, 10], color: [0, 0, 0.2], opacity: 0.5 },
    ])
    const [land, plates, sea] = layer.group.children as unknown as Array<{ renderOrder: number, material: { type: string }, geometry: { getAttribute(name: string): { array: ArrayLike<number> } | undefined } }>
    expect([sea.renderOrder < land.renderOrder, land.renderOrder < plates.renderOrder]).toEqual([true, true])
    expect(plates.material.type).toBe('LineDashedMaterial')
    expect(Array.from(plates.geometry.getAttribute('lineDistance')?.array ?? [])).toEqual([0, 10, 10, 20])
    layer.set([{ id: 'plates', kind: 'lines', segments: new Float32Array([0, 0, 0, 10, 0, 0]), color: [1, 0.4, 0.2], opacity: 0.8 }])
    expect((layer.group.children[0] as unknown as { material: { type: string } }).material.type).toBe('LineBasicMaterial')
  })

  it('replaces one group at a time, keeping the buffers of items whose geometry is unchanged', () => {
    const layer = new ReferenceLayer()
    const coast = new Float32Array([0, 0, 0, 10, 0, 0])
    layer.set([{ id: 'coast', kind: 'lines', segments: coast, color: [1, 1, 1], opacity: 0.5 }], 'foundation')
    layer.set([{ id: 'drops', kind: 'lines', segments: new Float32Array([0, 0, 0, 0, -5, 0]), color: [1, 1, 1], opacity: 0.4 }], 'derived')
    const drawn = layer.group.children.find((child) => child.type === 'LineSegments') as unknown as { material: { opacity: number } }
    layer.set([{ id: 'coast', kind: 'lines', segments: coast, color: [1, 1, 1], opacity: 0.2 }], 'foundation')
    expect(layer.group.children).toHaveLength(2)
    expect(layer.group.children).toContain(drawn)
    expect(drawn.material.opacity).toBe(0.2)
    layer.set([], 'derived')
    expect(layer.group.children).toEqual([drawn])
  })
})
