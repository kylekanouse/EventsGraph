import { describe, it, expect, vi } from 'vitest'

vi.mock('three-spritetext', async () => {
  const { Object3D } = await import('three')
  class FakeSpriteText extends Object3D {
    text: string
    material = { map: undefined, dispose: () => {} }
    constructor(text: string) { super(); this.text = text }
  }
  return { default: FakeSpriteText }
})

const { default: AvatarLayer } = await import('../AvatarLayer')

const at = (x: number) => ({ head: { p: [x, 0, 0] as [number, number, number], q: [0, 0, 0, 1] as [number, number, number, number] } })

describe('AvatarLayer', () => {

  it('places an avatar at its first pose, then eases it toward later ones', () => {
    const layer = new AvatarLayer()
    layer.upsert({ id: 'a', name: 'Ann', color: '#ff7f50', pose: at(10) })
    expect(layer.headPosition('a')).toBeUndefined()

    layer.update(16)
    expect(layer.headPosition('a')?.x).toBe(10)

    layer.move('a', at(20))
    layer.update(40)
    const x = layer.headPosition('a')?.x as number
    expect(x).toBeGreaterThan(10)
    expect(x).toBeLessThan(20)

    for (let i = 0; i < 60; i++) { layer.update(16) }
    expect(layer.headPosition('a')?.x).toBeCloseTo(20, 3)
  })

  it('shows hands only while a pose has them, and forgets a participant who leaves', () => {
    const layer = new AvatarLayer()
    layer.upsert({ id: 'a', name: 'Ann', color: '#ff7f50' })
    layer.move('a', { ...at(0), left: { p: [1, 0, 0], q: [0, 0, 0, 1] } })
    layer.update(16)
    const root = layer.group.getObjectByName('eg-avatar-a')!
    expect(root.children.map((child) => child.visible)).toEqual([true, true, false])

    layer.remove('a')
    expect(layer.size).toBe(0)
    expect(layer.group.getObjectByName('eg-avatar-a')).toBeUndefined()
  })
})
