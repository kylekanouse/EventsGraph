import { CONTRACT_VERSION, Message } from '../../contract'
import { BenchParams, createActivityPicker, createDelta, createFixture } from './fixtures'
import { FrameSummary, summarizeFrames } from './stats'

export interface BenchTarget {
  applyMessage(message: Message): unknown
  onLayoutStopped(cb: () => void): unknown
  drawCalls(): number | undefined
  layoutMsPerTick?(): number | undefined
  activityCounts?(): ActivityCounts | undefined
}

export interface ActivityCounts {
  inFlight?: number
  dropped?: number
  rejected: number
}

export interface FrameSampler {
  start(): void
  take(): number[]
  dispose(): void
}

export type PhaseName = 'layout' | 'settled' | 'activity' | 'delta'

export interface PhaseResult extends FrameSummary {
  drawCalls?: number
  heapMB?: number
  layoutMsPerTick?: number
  activities?: ActivityCounts
}

export interface BenchResult {
  params: BenchParams
  userAgent: string
  startedAt: string
  nodes: number
  links: number
  layoutStopMs?: number
  deltaLayoutStopMs?: number
  timedOut: PhaseName[]
  phases: Partial<Record<PhaseName, PhaseResult>>
}

const LAYOUT_TIMEOUT_MS: number = 60000,
      ACTIVITY_INTERVAL_MS: number = 100,
      SAMPLER_COMPONENT: string = 'eg-bench-sampler'

export const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

const heapMB = (): number | undefined => {
  const memory = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory
  return memory ? Math.round(memory.usedJSHeapSize / 1048576) : undefined
}

let frameSink: ((timeDelta: number) => void) | undefined

// A scene computes its tick order when it is created, so the sampler must be registered before the graph creates its scene.
const registerSamplerComponent = (): void => {
  const aframe = (globalThis as unknown as { AFRAME?: any }).AFRAME
  if (!aframe || aframe.components[SAMPLER_COMPONENT]) { return }
  aframe.registerComponent(SAMPLER_COMPONENT, {
    tick: (_time: number, timeDelta: number): void => { if (frameSink) { frameSink(timeDelta) } },
  })
}

registerSamplerComponent()

export const measurePhase = (target: BenchTarget, frameTimesMs: number[]): PhaseResult => {
  const msPerTick = target.layoutMsPerTick?.()
  return {
    ...summarizeFrames(frameTimesMs),
    drawCalls: target.drawCalls(),
    heapMB: heapMB(),
    layoutMsPerTick: (msPerTick === undefined) ? undefined : Math.round(msPerTick * 100) / 100,
    activities: target.activityCounts?.(),
  }
}

// window.requestAnimationFrame does not fire during an immersive WebXR session, so frames are sampled from A-Frame's own tick.
export const createAFrameSampler = (): FrameSampler => {

  let recording = false
  let frames: number[] = []

  const aframe = (window as unknown as { AFRAME?: any }).AFRAME
  const scene = document.querySelector('a-scene')

  if (aframe && aframe.components[SAMPLER_COMPONENT] && scene) {
    frameSink = (timeDelta: number): void => { if (recording && timeDelta > 0) { frames.push(timeDelta) } }
    scene.setAttribute(SAMPLER_COMPONENT, '')

    return {
      start: (): void => { frames = []; recording = true },
      take: (): number[] => { const out = frames; frames = []; return out },
      dispose: (): void => { recording = false; frameSink = undefined; scene.removeAttribute(SAMPLER_COMPONENT) },
    }
  }

  let last: number | undefined
  let handle: number | undefined
  const loop = (now: number): void => {
    if (recording && last !== undefined) { frames.push(now - last) }
    last = now
    handle = requestAnimationFrame(loop)
  }

  return {
    start: (): void => { frames = []; recording = true; last = undefined; handle = requestAnimationFrame(loop) },
    take: (): number[] => { const out = frames; frames = []; return out },
    dispose: (): void => { recording = false; if (handle !== undefined) { cancelAnimationFrame(handle) } },
  }
}

export const runBenchmark = async (
  target: BenchTarget,
  params: BenchParams,
  sampler: FrameSampler,
  onStatus: (message: string) => void = () => {},
): Promise<BenchResult> => {

  let layoutStopped: (() => void) | undefined
  target.onLayoutStopped(() => { if (layoutStopped) { layoutStopped() } })

  const waitForLayoutStop = (): Promise<boolean> => new Promise((resolve) => {
    const timer = setTimeout(() => { layoutStopped = undefined; resolve(false) }, LAYOUT_TIMEOUT_MS)
    layoutStopped = (): void => { clearTimeout(timer); layoutStopped = undefined; resolve(true) }
  })

  const graph = createFixture(params.kind, params.nodes, params.seed)

  let seq = 0
  const envelope = () => ({ contractVersion: CONTRACT_VERSION, feed: 'bench', seq: ++seq })

  const result: BenchResult = {
    params,
    userAgent: navigator.userAgent,
    startedAt: new Date().toISOString(),
    nodes: graph.nodes.length,
    links: graph.links.length,
    timedOut: [],
    phases: {},
  }

  const endPhase = (name: PhaseName): void => { result.phases[name] = measurePhase(target, sampler.take()) }

  sampler.start()

  onStatus(`layout: ${graph.nodes.length} nodes, ${graph.links.length} links`)
  const layoutStart = performance.now()
  const layoutWait = waitForLayoutStop()
  target.applyMessage({ ...envelope(), type: 'snapshot', graph })
  if (!(await layoutWait)) { result.timedOut.push('layout') }
  result.layoutStopMs = Math.round(performance.now() - layoutStart)
  endPhase('layout')

  onStatus(`settled: ${params.seconds}s`)
  await wait(params.seconds * 1000)
  endPhase('settled')

  if (params.rate > 0) {
    onStatus(`activity: ${params.rate}/s for ${params.seconds}s`)
    const pick = createActivityPicker(graph, params.seed)
    const perTick = params.rate * ACTIVITY_INTERVAL_MS / 1000
    let owed = 0
    const interval = setInterval(() => {
      owed += perTick
      for (; owed >= 1; owed--) {
        const activity = pick()
        if (activity) { target.applyMessage({ ...envelope(), type: 'activity', activity }) }
      }
    }, ACTIVITY_INTERVAL_MS)
    await wait(params.seconds * 1000)
    clearInterval(interval)
    endPhase('activity')
  }

  if (params.delta > 0) {
    onStatus(`delta: +${params.delta} nodes`)
    const deltaStart = performance.now()
    const deltaWait = waitForLayoutStop()
    const added = createDelta(graph, params.delta, params.seed)
    target.applyMessage({ ...envelope(), type: 'delta', delta: { upsertNodes: added.nodes, upsertLinks: added.links } })
    if (!(await deltaWait)) { result.timedOut.push('delta') }
    result.deltaLayoutStopMs = Math.round(performance.now() - deltaStart)
    endPhase('delta')
  }

  return result
}

export interface ResultOverlay {
  status(message: string): void
  done(result: object, filename: string): void
}

export const createOverlay = (title: string): ResultOverlay => {

  const el = document.createElement('div')
  el.className = 'eg-bench-overlay'
  Object.assign(el.style, {
    position: 'fixed', bottom: '40px', left: '56px', zIndex: '10000', maxWidth: '420px', maxHeight: '70vh',
    overflow: 'auto', padding: '8px 10px', background: 'rgba(0,0,0,0.8)', color: '#e6e6e6',
    font: '12px/1.4 monospace', whiteSpace: 'pre-wrap', textAlign: 'left', borderRadius: '4px',
  })
  document.body.appendChild(el)

  return {
    status: (message: string): void => { el.textContent = `${title} — ${message}` },
    done: (result: object, filename: string): void => {
      const json = JSON.stringify(result, null, 2)
      el.textContent = json + '\n'
      const link = document.createElement('a')
      link.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }))
      link.download = filename
      link.textContent = 'Download JSON'
      link.style.color = '#7cc4ff'
      el.appendChild(link)
    },
  }
}

export const startBenchmark = (target: BenchTarget, params: BenchParams): void => {

  const overlay = createOverlay('Benchmark running')
  const sampler = createAFrameSampler()

  runBenchmark(target, params, sampler, overlay.status)
    .then((result: BenchResult) => {
      sampler.dispose()
      ;(window as unknown as { __EVENTSGRAPH_BENCH__?: BenchResult }).__EVENTSGRAPH_BENCH__ = result
      console.info('EventsGraph benchmark result', result)
      overlay.done(result, `eventsgraph-bench-${result.params.kind}-${result.params.nodes}-${Date.now()}.json`)
    })
    .catch((err: unknown) => {
      sampler.dispose()
      overlay.status('failed: ' + String(err))
    })
}
