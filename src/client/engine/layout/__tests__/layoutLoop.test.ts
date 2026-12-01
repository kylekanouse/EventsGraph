import { describe, expect, it } from 'vitest'
import { runLayoutLoop, LoopClock } from '../layoutLoop'
import { DEFAULT_LAYOUT_PARAMS, FromLayout, LayoutPort, ToLayout } from '../layoutProtocol'

const harness = () => {
  let now = 0, next = 0
  const timers = new Map<number, () => void>()
  const clock: LoopClock = {
    now: () => now,
    setTimeout: (fn) => { timers.set(++next, fn); return next },
    clearTimeout: (handle) => { timers.delete(handle as number) },
  }
  const sent: FromLayout[] = []
  const port: LayoutPort = { postMessage: (message) => sent.push(message as FromLayout), onmessage: null }
  runLayoutLoop(port, clock)
  const send = (data: ToLayout): void => port.onmessage?.({ data })
  const flush = (): void => {
    while (timers.size) {
      const [id, fn] = timers.entries().next().value as [number, () => void]
      timers.delete(id)
      now += 1
      fn()
    }
  }
  return { send, flush, sent }
}

describe('runLayoutLoop', () => {

  it('pins a whole graph with one frame for the burst of constraints and settles after one tick', () => {
    const { send, flush, sent } = harness()
    const nodes = Array.from({ length: 50 }, (_, i) => ({ slot: i, x: i, y: 0, z: 0 }))
    send({ type: 'init', capacity: 50, params: DEFAULT_LAYOUT_PARAMS })
    send({ type: 'topology', version: 1, capacity: 50, change: { addNodes: nodes, alpha: 1 } })
    sent.length = 0
    nodes.forEach((n) => send({ type: 'constrain', slot: n.slot, axes: { x: n.slot * 2, y: 1, z: 2 } }))
    flush()

    expect(sent.filter((m) => m.type === 'settled')).toHaveLength(1)
    const frames = sent.flatMap((m) => m.type === 'frame' ? [m] : [])
    expect(frames).toHaveLength(2)
    frames.forEach((frame) => expect(Array.from(frame.positions.slice(0, 6))).toEqual([0, 1, 2, 2, 1, 2]))
  })
})
