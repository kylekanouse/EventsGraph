import { BenchTarget, FrameSampler, PhaseResult, ResultOverlay, createAFrameSampler, createOverlay, measurePhase, wait } from './BenchmarkRunner'

export interface SessionScene {
  context?: string
  view?: string
  nodes: number
  links: number
}

export interface SessionResult {
  mode: 'session'
  params: { seconds: number }
  context?: string
  view?: string
  userAgent: string
  startedAt: string
  nodes: number
  links: number
  layoutStopMs?: number
  phases: { session: PhaseResult }
}

const DEFAULT_SECONDS: number = 30,
      MAX_SECONDS: number = 600

export const parsePerfSeconds = (search: string): number | undefined => {
  const value = new URLSearchParams(search).get('perf')
  if (value === null) { return undefined }
  const n = Math.floor(Number(value))
  return (Number.isFinite(n) && n >= 1) ? Math.min(MAX_SECONDS, n) : DEFAULT_SECONDS
}

export const recordSession = async (
  target: BenchTarget,
  scene: () => SessionScene,
  seconds: number,
  sampler: FrameSampler,
): Promise<SessionResult> => {

  const startedAt = new Date().toISOString(),
        start = performance.now()

  let layoutStopMs: number | undefined
  target.onLayoutStopped(() => { if (layoutStopMs === undefined) { layoutStopMs = Math.round(performance.now() - start) } })

  sampler.start()
  await wait(seconds * 1000)
  const session = measurePhase(target, sampler.take()),
        { context, view, nodes, links } = scene()

  return { mode: 'session', params: { seconds }, context, view, userAgent: navigator.userAgent, startedAt, nodes, links, layoutStopMs, phases: { session } }
}

export interface SessionSampling {
  snapshot(): void
}

// Records once, from the first snapshot the feed delivers.
export const startSessionSampler = (
  target: BenchTarget,
  scene: () => SessionScene,
  seconds: number,
  overlay: ResultOverlay = createOverlay('Session sample'),
  sampler: FrameSampler = createAFrameSampler(),
): SessionSampling => {

  let started = false
  overlay.status(`waiting for the first snapshot, then ${seconds}s`)

  return {
    snapshot: (): void => {
      if (started) { return }
      started = true
      overlay.status(`recording ${seconds}s`)
      recordSession(target, scene, seconds, sampler)
        .then((result: SessionResult) => {
          sampler.dispose()
          ;(window as unknown as { __EVENTSGRAPH_BENCH__?: SessionResult }).__EVENTSGRAPH_BENCH__ = result
          console.info('EventsGraph session sample', result)
          const name = (result.context ?? 'session').replace(/[^a-z0-9-]+/gi, '-')
          overlay.done(result, `eventsgraph-session-${name}-${result.view ?? 'default'}-${Date.now()}.json`)
        })
        .catch((err: unknown) => {
          sampler.dispose()
          overlay.status('failed: ' + String(err))
        })
    },
  }
}
