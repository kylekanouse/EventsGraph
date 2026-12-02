import LayoutSession from './LayoutSession'
import { LayoutParams, LayoutPort, ToLayout } from './layoutProtocol'

export interface LoopClock {
  now(): number
  setTimeout(fn: () => void, ms: number): unknown
  clearTimeout(handle: unknown): void
}

const defaultClock: LoopClock = {
  now: () => performance.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
}

// The layout worker's body. Ticks are paced to params.ticksPerSecond and frames to params.framesPerSecond;
// position buffers are transferred to the main thread and handed back with returnBuffer.
export const runLayoutLoop = (port: LayoutPort, clock: LoopClock = defaultClock): void => {

  let session: LayoutSession | undefined,
      params: LayoutParams | undefined,
      capacity = 0,
      frameNo = 0,
      topologyVersion = 0,
      lastFrameAt = -Infinity,
      msPerTick = 0,
      timer: unknown,
      frameSoon: unknown

  const pool: Float32Array[] = []

  const postFrame = (): void => {
    if (!session) { return }
    const length = capacity * 3
    let buffer = pool.pop()
    while (buffer && buffer.length !== length) { buffer = pool.pop() }
    if (!buffer) { buffer = new Float32Array(length) }
    session.write(buffer)
    lastFrameAt = clock.now()
    port.postMessage(
      { type: 'frame', frameNo: ++frameNo, topologyVersion, positions: buffer, alpha: session.alpha, msPerTick },
      [buffer.buffer],
    )
  }

  // A view change constrains every node, one message each; the client already shows each constrained node, so a
  // burst needs only one frame after it.
  const postFrameSoon = (): void => {
    if (frameSoon === undefined) {
      frameSoon = clock.setTimeout(() => { frameSoon = undefined; postFrame() }, 0)
    }
  }

  const schedule = (delayMs: number = 0): void => {
    if (timer === undefined && session?.running) {
      timer = clock.setTimeout(loop, Math.max(0, delayMs))
    }
  }

  const loop = (): void => {

    timer = undefined
    if (!session || !params || !session.running) { return }

    const start = clock.now()
    const ended = session.tick()
    const spent = clock.now() - start
    msPerTick = msPerTick ? msPerTick * 0.9 + spent * 0.1 : spent

    if (ended) {
      postFrame()
      port.postMessage({ type: 'settled', frameNo, topologyVersion })
      return
    }

    if (clock.now() - lastFrameAt >= 1000 / params.framesPerSecond) { postFrame() }

    schedule(1000 / params.ticksPerSecond - spent)
  }

  port.onmessage = ({ data }: { data: ToLayout }): void => {

    switch (data.type) {
      case 'init':
        params = data.params
        capacity = data.capacity
        session = new LayoutSession(data.params, clock.now)
        break
      case 'topology':
        capacity = data.capacity
        topologyVersion = data.version
        session?.apply(data.change)
        postFrame()
        schedule()
        break
      case 'constrain':
        session?.constrain(data.slot, data.axes, data.travelMs)
        postFrameSoon()
        schedule()
        break
      case 'pull':
        session?.pull(data.slot, data.target)
        break
      case 'forces':
        session?.setForces(data.forces)
        break
      case 'nudge':
        session?.nudge(data.alpha)
        schedule()
        break
      case 'setRunning':
        session?.setPaused(!data.running)
        schedule()
        break
      case 'returnBuffer':
        if (data.buffer.length === capacity * 3 && pool.length < 3) { pool.push(data.buffer) }
        break
      case 'dispose':
        if (timer !== undefined) { clock.clearTimeout(timer) }
        if (frameSoon !== undefined) { clock.clearTimeout(frameSoon) }
        timer = undefined
        frameSoon = undefined
        session = undefined
        port.onmessage = null
        break
    }
  }
}
