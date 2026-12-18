import { afterEach, describe, it, expect, vi } from 'vitest'
import { Object3D } from 'three'

vi.mock('three-spritetext', async () => {
  const { Object3D: Base } = await import('three')
  return {
    default: class extends Base {
      text: string
      color = ''
      textHeight = 0
      padding = 0
      constructor(text: string = '') { super(); this.text = text }
    },
  }
})

const { default: Loader } = await import('../Loader')

type Sprite = Object3D & { text: string }

// A sprite drawn with no text uploads a canvas with no width, which WebGL refuses.
const drawnEmpty = (loader: InstanceType<typeof Loader>): Sprite[] =>
  (loader.getObject3D().children as Sprite[]).filter((sprite) => sprite.visible && sprite.text === '')

afterEach(() => { vi.useRealTimers() })

describe('Loader', () => {

  it('never draws a sprite with empty text, before, during or after progress', () => {
    const loader = new Loader()
    expect(drawnEmpty(loader)).toEqual([])
    loader.updateProgress(undefined)
    expect(drawnEmpty(loader)).toEqual([])
    loader.updateProgress(0.42)
    expect(drawnEmpty(loader)).toEqual([])
    expect((loader.getObject3D().children as Sprite[]).some((sprite) => sprite.text === '42%' && sprite.visible)).toBe(true)
    loader.updateProgress(undefined)
    expect(drawnEmpty(loader)).toEqual([])
  })

  it('runs one animation however often it is started, and stops it', () => {
    vi.useFakeTimers()
    const loader = new Loader()
    loader.start().start().start()
    expect(vi.getTimerCount()).toBe(1)
    loader.stop()
    expect(vi.getTimerCount()).toBe(0)
  })
})
