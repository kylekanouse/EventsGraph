import { describe, expect, it } from 'vitest'
import { Pose, ViewSpecSchema } from '../../../../contract'
import type { Scheduler } from '../../../viewmodel/store'
import { FIT_WAIT_MS, fitOnce } from '../fitOnce'
import { cameraBounds, clampCamera, desktopHome, fitPose, pinnedToExtent } from '../systems'

const round = (pose: Pose | undefined) => pose && { position: pose.position.map((v) => Math.round(v)), target: pose.target.map((v) => Math.round(v)) }

describe('fitPose', () => {

  it('frames the bounding sphere of the nodes, with their radii, seen straight on', () => {
    const pose = fitPose([{ position: [-100, 0, 0], radius: 10 }, { position: [100, 50, 0], radius: 10 }])
    expect(pose?.target).toEqual([0, 25, 0])
    const reach = 1.1 * (Math.hypot(100, 25) + 10) / Math.sin(40 * Math.PI / 180)
    expect(pose?.position[2]).toBeCloseTo(reach, 6)
  })

  it('stands further back when the visible area is narrower than it is tall, and no further when it is wider', () => {
    const nodes = [{ position: [0, 0, 0] as [number, number, number], radius: 50 }]
    const wide = fitPose(nodes, 80, 1.75)!, square = fitPose(nodes, 80, 1)!, narrow = fitPose(nodes, 80, 0.5)!
    expect(wide.position[2]).toBeCloseTo(square.position[2], 9)
    expect(narrow.position[2]).toBeCloseTo(1.1 * 50 / Math.sin(Math.atan(Math.tan(40 * Math.PI / 180) * 0.5)), 6)
  })

  it('frames at least a small sphere, so one node does not fill the screen, and nothing when there is nothing', () => {
    expect(round(fitPose([{ position: [5, 5, 5], radius: 1 }]))).toEqual({ position: [5, 5, 39], target: [5, 5, 5] })
    expect(fitPose([])).toBeUndefined()
  })

  it('is a home a view may declare, starting from its extent until it is framed', () => {
    const view = ViewSpecSchema.parse({ id: 'v', label: 'V', space: { system: 'cartesian', x: { property: 'a', range: [0, 100] } }, home: { desktop: 'fit' } })
    expect(desktopHome(view as never).target).toEqual([50, 0, 0])
  })
})

describe('pinnedToExtent', () => {

  const space = (spec: unknown) => ViewSpecSchema.parse({ id: 'v', label: 'V', space: spec }).space!

  const ranged = (property: string) => ({ property, range: [0, 100] })

  it('holds when the space puts every node it places inside its extent, so the extent frames them', () => {
    expect(pinnedToExtent(space({ system: 'cartesian', x: ranged('a'), y: { ...ranged('b'), constraint: 'pin' }, z: ranged('c') }))).toBe(true)
    expect(pinnedToExtent(space({ system: 'spherical', lat: { property: 'lat' }, lon: { property: 'lon' } }))).toBe(true)
    expect(pinnedToExtent(space({ system: 'spherical', lat: { property: 'lat' }, lon: { property: 'lon' }, radius: { property: 'd', range: [0.5, 1] } }))).toBe(true)
    expect(pinnedToExtent(space({ system: 'polar', radius: { property: 'r', range: [0, 100] }, angle: { property: 'a' } }))).toBe(true)
  })

  it('does not hold when an axis pulls, has no range, is left to the layout, or a radius reaches past the surface', () => {
    expect(pinnedToExtent(space({ system: 'cartesian', x: { ...ranged('a'), constraint: 'pull' }, y: ranged('b'), z: ranged('c') }))).toBe(false)
    expect(pinnedToExtent(space({ system: 'cartesian', x: ranged('a'), y: { property: 'b' }, z: ranged('c') }))).toBe(false)
    expect(pinnedToExtent(space({ system: 'cartesian', x: ranged('a'), z: ranged('c') }))).toBe(false)
    expect(pinnedToExtent(space({ system: 'cartesian' }))).toBe(false)
    expect(pinnedToExtent(space({ system: 'spherical', lat: { property: 'lat' }, lon: { property: 'lon' }, radius: { property: 'alt', range: [1, 3] } }))).toBe(false)
    expect(pinnedToExtent(space({ system: 'spherical', lat: { property: 'lat' }, lon: { property: 'lon' }, radius: { property: 'alt' } }))).toBe(false)
    expect(pinnedToExtent(space({ system: 'polar', radius: { property: 'r', range: [0, 100] } }))).toBe(false)
    expect(pinnedToExtent(space({ system: 'polar', radius: { property: 'r', range: [0, 100] }, angle: { property: 'a' }, height: { property: 'h' } }))).toBe(false)
  })
})

describe('fitOnce', () => {

  const harness = (drawn = false) => {
    const listeners = { settled: [] as Array<() => void>, loaded: [] as Array<() => void>, input: [] as Array<() => void> }
    const timers: Array<{ cb: () => void, ms: number, cleared: boolean }> = []
    const scheduler: Scheduler = {
      now: () => 0,
      setTimeout: (cb, ms) => { timers.push({ cb, ms, cleared: false }); return timers.length - 1 },
      clearTimeout: (handle) => { timers[handle as number].cleared = true },
    }
    let visible: Pose | undefined
    const applied: Pose[] = [], moves: boolean[] = []
    const cancel = fitOnce({
      onSettled: (l) => { listeners.settled.push(l); return () => { listeners.settled = listeners.settled.filter((x) => x !== l) } },
      onLoaded: (l) => { listeners.loaded.push(l); return () => { listeners.loaded = listeners.loaded.filter((x) => x !== l) } },
      onInput: (l) => { listeners.input.push(l); return () => { listeners.input = listeners.input.filter((x) => x !== l) } },
      pose: () => visible,
      apply: (pose, move) => { applied.push(pose); moves.push(move) },
      drawn: () => drawn,
    }, scheduler)
    const pose: Pose = { position: [0, 0, 100], target: [0, 0, 0] }
    return {
      listeners, timers, applied, moves, cancel,
      show: () => { visible = pose },
      settle: () => [...listeners.settled].forEach((l) => l()),
      load: () => [...listeners.loaded].forEach((l) => l()),
      fire: () => timers.filter((t) => !t.cleared).forEach((t) => { t.cleared = true; t.cb() }),
      touch: () => [...listeners.input].forEach((l) => l()),
    }
  }

  it('frames once, when the layout first settles with something to show, and never again', () => {
    const h = harness()
    h.settle()
    expect(h.applied).toEqual([])
    h.show(); h.settle(); h.settle(); h.load(); h.fire()
    expect(h.applied).toHaveLength(1)
    expect(h.moves).toEqual([true])
    expect(h.listeners.settled.length + h.listeners.loaded.length + h.listeners.input.length).toBe(0)
  })

  it('frames anyway a while after data arrives when the layout does not settle', () => {
    const h = harness()
    h.load()
    expect(h.timers.map((t) => t.ms)).toEqual([FIT_WAIT_MS])
    h.show(); h.fire()
    expect(h.applied).toHaveLength(1)
  })

  it('only sets home, without moving the camera, once the person has moved it', () => {
    const h = harness()
    h.load(); h.touch(); h.show(); h.fire()
    expect(h.applied).toHaveLength(1)
    expect(h.moves).toEqual([false])
  })

  it('starts waiting at once on a scene already drawn, and does nothing once cancelled', () => {
    const h = harness(true)
    expect(h.timers).toHaveLength(1)
    h.cancel(); h.show(); h.settle(); h.fire()
    expect(h.applied).toEqual([])
  })
})

describe('the camera an agent sets', () => {

  const bounds = { centre: [0, 0, 0] as [number, number, number], radius: 100 }

  it('keeps a pose inside the bounds as it is', () => {
    expect(clampCamera({ position: [0, 50, 300], target: [10, 0, 0] }, bounds)).toEqual({ position: [0, 50, 300], target: [10, 0, 0] })
  })

  it('brings the target inside the bounds and the position within four radii of their centre', () => {
    expect(round(clampCamera({ position: [0, 0, 10000], target: [500, 0, 0] }, bounds))).toEqual({ position: [0, 0, 400], target: [100, 0, 0] })
  })

  it('never puts the camera on its target', () => {
    expect(clampCamera({ position: [0, 0, 0], target: [0, 0, 0] }, bounds)).toEqual({ position: [0, 0, 100], target: [0, 0, 0] })
  })

  it('is bounded by the view\'s extent, or without a view by what is drawn, and nowhere when nothing is', () => {
    const view = ViewSpecSchema.parse({ id: 'v', label: 'V', space: { system: 'cartesian', x: { property: 'a', range: [0, 100] } } })
    expect(cameraBounds(view as never, [])?.centre).toEqual([50, 0, 0])
    expect(cameraBounds(undefined, [{ position: [0, 0, 0], radius: 1 }, { position: [100, 0, 0], radius: 1 }])).toEqual({ centre: [50, 0, 0], radius: 51 })
    expect(cameraBounds(undefined, [])).toBeUndefined()
  })
})
