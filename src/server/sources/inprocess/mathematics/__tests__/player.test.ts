import { describe, expect, it } from 'vitest'
import { Payload } from '../../../../../contract'
import { Process } from '../domain/process'
import { PAYLOADS_PER_TICK, PlaybackDeps, Player, Players, Projector, Speed, TICK_MS } from '../playback/Player'

// A process whose step k yields `burst` copies of k, so what was sent shows exactly which steps ran.
const counter = (length: number, burst: number = 1): Process<number> & { state(): number } => {
  let at = 0
  return {
    get stepCount() { return at },
    length,
    step: () => { at++; return Array.from({ length: burst }, () => at) },
    reset: () => { at = 0 },
    state: () => at,
  }
}

const projector: Projector<number, number> = {
  snapshot: (state, at) => ({ type: 'snapshot', at, graph: { nodes: [{ id: `at${state}` }], links: [] } }),
  payloads: (events, _state, at) => events.map((k): Payload => ({ type: 'activity', activity: { id: `s${k}`, at, kind: 'Step', node: 'n' } })),
}

const clock = () => {
  let now = 0, next = 0
  const timers = new Map<number, () => void>()
  const deps: PlaybackDeps = { now: () => now, setInterval: (run) => { timers.set(++next, run); return next }, clearInterval: (handle) => { timers.delete(handle as number) } }
  const advance = (ms: number) => { for (let t = 0; t < ms; t += TICK_MS) { now += TICK_MS; timers.forEach((run) => run()) } }
  return { deps, timers, advance }
}

const made = (length: number, speed: Speed, burst?: number) => {
  const time = clock(), sent: Payload[] = []
  const player = new Player(counter(length, burst), projector, (p) => sent.push(p as Payload), time.deps, speed, 'test')
  return { player, sent, ...time }
}

const steps = (sent: Payload[]): number[] => sent.flatMap((p) => p.type === 'activity' ? [Number(p.activity.id.slice(1))] : [])

const snapshots = (sent: Payload[]): string[] => sent.flatMap((p) => p.type === 'snapshot' ? [p.graph.nodes[0].id] : [])

describe('a player', () => {

  it('sends a snapshot and plays as it starts, at its speed in steps a second', () => {
    const { player, sent, advance } = made(100, 5)
    player.start()
    expect(snapshots(sent)).toEqual(['at0'])
    expect(player.state).toBe('playing')
    advance(1000)
    expect(steps(sent)).toEqual([1, 2, 3, 4, 5])
    advance(1000)
    expect(player.position).toBe(10)
  })

  it('stops on pause and goes on from the same place on play', () => {
    const { player, sent, advance, timers } = made(100, 10)
    player.start()
    advance(500)
    expect(player.pause()).toBe('Paused at step 5 of 100.')
    expect(timers.size).toBe(0)
    advance(1000)
    expect(player.position).toBe(5)
    expect(player.play()).toBe('Playing at 10 steps a second from step 5 of 100.')
    advance(300)
    expect(steps(sent)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
  })

  it('steps one at a time, paused', () => {
    const { player, sent } = made(100, 1)
    player.start()
    expect(player.step()).toBe('Stepped to step 1 of 100.')
    expect(player.step()).toBe('Stepped to step 2 of 100.')
    expect(player.state).toBe('paused')
    expect(steps(sent)).toEqual([1, 2])
  })

  it('goes back by replaying from the start silently, then sends a snapshot of where it is', () => {
    const { player, sent, advance } = made(100, 10)
    player.start()
    advance(700)
    const before = steps(sent).length
    expect(player.back()).toBe('Back to step 6 of 100.')
    expect(steps(sent)).toHaveLength(before)
    expect(snapshots(sent)).toEqual(['at0', 'at6'])
    expect(player.back()).toBe('Back to step 5 of 100.')
    for (let i = 0; i < 5; i++) { player.back() }
    expect(player.back()).toBe('Already at the start.')
  })

  it('restarts from a snapshot of the start, and plays', () => {
    const { player, sent, advance } = made(100, 10)
    player.start()
    advance(500)
    player.pause()
    expect(player.restart()).toBe('Restarted. Playing at 10 steps a second from step 0 of 100.')
    expect(snapshots(sent)).toEqual(['at0', 'at0'])
    advance(200)
    expect(steps(sent).slice(-2)).toEqual([1, 2])
  })

  it('changes speed while it plays', () => {
    const { player, advance } = made(1000, 1)
    player.start()
    advance(1000)
    expect(player.position).toBe(1)
    expect(player.setSpeed(25)).toBe('Playing at 25 steps a second.')
    advance(1000)
    expect(player.position).toBe(26)
  })

  it('stops at the end of a finite run and says so', () => {
    const { player, advance, timers } = made(3, 25)
    player.start()
    advance(1000)
    expect(player.position).toBe(3)
    expect(player.state).toBe('paused')
    expect(timers.size).toBe(0)
    expect(player.play()).toBe('The run is complete at step 3 of 3. Restart to play it again.')
  })

  it('sends a batch of steps at most once in its batch time, and what is waiting when paused', () => {
    const time = clock(), sent: Payload[][] = []
    const batched: Projector<number, number> = { ...projector, payloads: (events, state, at) => { sent.push(projector.payloads(events, state, at)); return [] } }
    const player = new Player(counter(100, 1), batched, () => {}, time.deps, 10, 'test', { batchMs: 1000 })
    player.start()
    time.advance(2500)
    expect(sent.map((batch) => batch.length)).toEqual([1, 10, 10])
    player.pause()
    expect(sent.map((batch) => batch.length)).toEqual([1, 10, 10, 4])
  })

  it('sends at most its budget of payloads in a tick', () => {
    const { player, sent, advance } = made(100, 25, 20)
    player.start()
    advance(TICK_MS)
    expect(sent.length - 1).toBe(PAYLOADS_PER_TICK)
  })
})

describe('the players', () => {

  it('keep one player per viewer\'s feed, reached by its subscriber, and close it with the feed', () => {
    const players = new Players()
    const a = made(100, 5), b = made(100, 5)
    const closeA = players.open({ session: 's', feed: 'f1' }, a.player)
    const closeB = players.open({ session: 's', feed: 'f2' }, b.player)
    expect(players.get({ session: 's', feed: 'f1', by: 'assistant' })).toBe(a.player)
    expect(players.get({ session: 's', feed: 'f2' })).toBe(b.player)
    expect(players.get(undefined)).toBeUndefined()
    a.player.pause()
    a.advance(1000)
    b.advance(1000)
    expect([a.player.position, b.player.position]).toEqual([0, 5])
    closeA()
    closeA()
    expect(players.get({ session: 's', feed: 'f1' })).toBeUndefined()
    expect(b.timers.size).toBe(1)
    closeB()
    expect(b.timers.size).toBe(0)
    expect(players.size).toBe(0)
  })
})
