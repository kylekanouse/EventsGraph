import { describe, it, expect, vi } from 'vitest'

// Vite defines the channel id at build time.
vi.stubGlobal('__OBSERVER_NODE_FOCUSED_CHANNEL_ID__', 'nodeFocused')

const { default: Observer } = await import('../../Observer')
const { default: EGNodeFocusedObserved } = await import('../EGNodeFocusedObserved')

const node = (id: string) => ({ id, onBlurred: vi.fn() })

describe('EGNodeFocusedObserved', () => {

  const controller = { moveCameraToEntity: vi.fn() }
  EGNodeFocusedObserved.init(controller as any)
  const bus = new Observer<{}>('focus-test-sender')
  const send = (message: { isFocused: boolean, node: unknown }): void => { bus.send('nodeFocused', message) }

  it('forgets the focused node when that node is blurred, and only then', () => {
    const a = node('a'), b = node('b')

    send({ isFocused: true, node: a })
    expect(EGNodeFocusedObserved.node).toBe(a)
    expect(controller.moveCameraToEntity).toHaveBeenCalledWith(a)

    send({ isFocused: false, node: b })
    expect(EGNodeFocusedObserved.node).toBe(a)

    send({ isFocused: false, node: a })
    expect(EGNodeFocusedObserved.node).toBeUndefined()
  })

  it('blurs the previous node when another is focused', () => {
    const a = node('a2'), b = node('b2')
    send({ isFocused: true, node: a })
    send({ isFocused: true, node: b })
    expect(a.onBlurred).toHaveBeenCalled()
    expect(EGNodeFocusedObserved.node).toBe(b)
  })

  it('keeps a node focused when it is focused again', () => {
    const a = node('a3')
    send({ isFocused: true, node: a })
    send({ isFocused: true, node: a })
    expect(a.onBlurred).not.toHaveBeenCalled()
    expect(EGNodeFocusedObserved.node).toBe(a)
  })
})
