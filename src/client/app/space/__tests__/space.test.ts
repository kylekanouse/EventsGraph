import { describe, expect, it } from 'vitest'
import { Node } from '../../../../contract'
import { NodeHandle, SceneEvent, SceneEvents, emptyChangeSet } from '../../../engine/scene/SceneRenderer'
import { chooseView } from '../chooseView'
import { quakeViews } from '../../__tests__/quakeViews'
import { axisValue } from '../scales'
import { spaceControl, TRAVEL_MAX_NODES, TRAVEL_MS } from '../spaceControl'
import { SPHERE_RADIUS, desktopHome, extentOf, headsetTransform, pinsAxes, place } from '../systems'
import { CompleteView as ViewSpec, SpaceSpec } from '../../../../contract'

const globe: SpaceSpec = { system: 'spherical', projection: 'globe', lat: { property: 'lat' }, lon: { property: 'lon' }, radius: { property: 'depth', domain: [0, 700], range: [1, 0.6] } }
const table: SpaceSpec = { ...globe, projection: 'table', centreLon: 150 }
const round = (xyz: Record<string, number | undefined>) => Object.fromEntries(Object.entries(xyz).map(([k, v]) => [k, Math.round(v as number) + 0]))

describe('axis scales', () => {

  it('maps linear, log, time and ordinal values onto the range', () => {
    expect(axisValue({ property: 'v', domain: [0, 10], range: [0, 100] }, 5)).toBe(50)
    expect(axisValue({ property: 'v', scale: 'log', domain: [1, 100], range: [0, 2] }, 10)).toBe(1)
    expect(axisValue({ property: 'v', scale: 'time', domain: [0, 1000], range: [0, 1] }, new Date(500).toISOString())).toBe(0.5)
    expect(axisValue({ property: 'v', scale: 'ordinal', order: ['edge', 'core', 'data'], range: [0, 100] }, 'core')).toBe(50)
  })

  it('cannot place what is missing, not a number, or not listed', () => {
    expect(axisValue({ property: 'v', range: [0, 1] }, undefined)).toBeUndefined()
    expect(axisValue({ property: 'v', range: [0, 1] }, 'abc')).toBeUndefined()
    expect(axisValue({ property: 'v', scale: 'log', range: [0, 1] }, 0)).toBeUndefined()
    expect(axisValue({ property: 'v', scale: 'ordinal', order: ['a'] }, 'b')).toBeUndefined()
  })
})

describe('spherical spaces', () => {

  it('put the north pole at the top of a globe and the centre longitude facing +z, deeper further in', () => {
    expect(round(place(globe, { lat: 90, lon: 0 })?.constrain ?? {})).toEqual({ x: 0, y: SPHERE_RADIUS, z: 0 })
    expect(round(place(globe, { lat: 0, lon: 0 })?.constrain ?? {})).toEqual({ x: 0, y: 0, z: SPHERE_RADIUS })
    expect(round(place(globe, { lat: 0, lon: 0, depth: 700 })?.constrain ?? {})).toEqual({ x: 0, y: 0, z: Math.round(0.6 * SPHERE_RADIUS) })
  })

  it('lay a table out east along x and north along -z, centred on its longitude, with depth below the surface', () => {
    expect(round(place(table, { lat: 0, lon: 150 })?.constrain ?? {})).toEqual({ x: 0, y: 0, z: 0 })
    const east = place(table, { lat: 30, lon: -170, depth: 350 })?.constrain
    expect(east?.x).toBeCloseTo(40 * Math.PI / 180 * SPHERE_RADIUS)
    expect(east?.z).toBeCloseTo(-30 * Math.PI / 180 * SPHERE_RADIUS)
    expect(east?.y).toBeCloseTo(-0.2 * SPHERE_RADIUS)
  })

  it('leave a node without a position unplaced', () => {
    expect(place(globe, { depth: 10 })).toBeUndefined()
  })
})

describe('cartesian spaces', () => {

  const space: SpaceSpec = { system: 'cartesian', x: { property: 'time', domain: [0, 10], range: [-100, 100] }, y: { property: 'tier', scale: 'ordinal', order: ['a', 'b'], range: [0, 50], constraint: 'pull' } }

  it('pin or pull each mapped axis and leave the others to the layout', () => {
    expect(place(space, { time: 5, tier: 'b' })).toEqual({ constrain: { x: 0 }, pull: { y: 50 } })
    expect(place(space, { time: 10 })).toEqual({ constrain: { x: 100 } })
    expect(place(space, {})).toBeUndefined()
    expect(pinsAxes(space)).toBe(true)
    expect(pinsAxes({ system: 'cartesian', y: space.y })).toBe(false)
  })
})

describe('extents, home poses and headset scale', () => {

  const view = (space: SpaceSpec, extra: Partial<ViewSpec> = {}): ViewSpec => ({ id: 'v', label: 'V', space, ...extra })

  it('frame a globe straight on and a table from above and in front', () => {
    const g = desktopHome(view(globe))
    expect(g.target).toEqual([0, 0, 0])
    expect(g.position[2]).toBeGreaterThan(SPHERE_RADIUS * 1.5)
    const t = desktopHome(view(table))
    expect(t.position[1]).toBeGreaterThan(0)
    expect(t.position[2]).toBeGreaterThan(0)
  })

  it('make a table 1.5 m across at standing height in front of the viewer', () => {
    const transform = headsetTransform(view(table, { scale: { metres: 1.5, height: 1 } }))
    expect(2 * extentOf(table).half[0] * transform.scale).toBeCloseTo(1.5)
    expect(transform.position[1]).toBe(1)
    expect(transform.position[2]).toBeLessThan(0)
  })
})

const fakeRenderer = (records: Record<string, Node>) => {
  const listeners = new Map<string, Array<(e: unknown) => void>>()
  const calls: string[] = []
  return {
    calls,
    records,
    record: (id: string) => records[id],
    nodes: () => Object.keys(records).map((id) => ({ id }) as NodeHandle),
    constrain: (id: string, axes: object, options?: { travelMs?: number }) => { calls.push(`constrain ${id} ${Object.keys(axes).join('')}${options?.travelMs ? ` travel ${options.travelMs}` : ''}`) },
    unpin: (id: string) => { calls.push(`unpin ${id}`) },
    pull: (id: string, target?: object) => { if (target) { calls.push(`pull ${id} ${Object.keys(target).join('')}`) } },
    setForces: (forces: { center: boolean }) => { calls.push(`center ${forces.center}`) },
    on: <K extends keyof SceneEvents>(event: K, cb: (e: SceneEvents[K]) => void) => {
      listeners.set(event, [...(listeners.get(event) || []), cb as (e: unknown) => void])
      return () => {}
    },
    emit: <K extends keyof SceneEvents>(event: K, e: SceneEvents[K]) => { (listeners.get(event) || []).forEach((cb) => cb(e)) },
  }
}

const changed = (over: Partial<SceneEvent['changes']>): SceneEvent => ({ version: 1, nodes: 0, links: 0, changes: { ...emptyChangeSet(), ...over } })

describe('spaceControl', () => {

  it('places what the view can, again only when it changes, shells the rest, and lets go without a view', () => {
    const renderer = fakeRenderer({ q: { id: 'q', attrs: { lat: 0, lon: 90 } }, feed: { id: 'feed' } })
    const control = spaceControl(renderer)
    control.setView({ id: 'g', label: 'G', space: globe, unplaced: 'shell' })
    expect(renderer.calls).toEqual(['center false', 'constrain q xyz', 'constrain feed ', 'pull feed radius'])

    renderer.calls.length = 0
    renderer.emit('changed', changed({ updatedNodes: ['q'] }))
    expect(renderer.calls).toEqual([])
    renderer.records.q = { id: 'q', attrs: { lat: 1, lon: 90 } }
    renderer.emit('changed', changed({ updatedNodes: ['q'] }))
    expect(renderer.calls).toEqual(['constrain q xyz'])

    renderer.calls.length = 0
    control.setView(undefined)
    expect(renderer.calls).toEqual(['center true', 'unpin q', 'unpin feed'])
  })

  it('moves bodies to a view the viewer chose over the travel time, and places arriving data at once', () => {
    const renderer = fakeRenderer({ q: { id: 'q', attrs: { lat: 0, lon: 90 } } })
    const control = spaceControl(renderer)
    control.setView({ id: 'g', label: 'G', space: globe }, { travel: true })
    expect(renderer.calls).toEqual(['center false', `constrain q xyz travel ${TRAVEL_MS}`])
    renderer.calls.length = 0
    renderer.records.r = { id: 'r', attrs: { lat: 10, lon: 20 } }
    renderer.emit('changed', changed({ addedNodes: ['r'] }))
    renderer.records.q = { id: 'q', attrs: { lat: 5, lon: 90 } }
    renderer.emit('changed', changed({ updatedNodes: ['q'] }))
    expect(renderer.calls).toEqual(['constrain r xyz', 'constrain q xyz'])
    renderer.calls.length = 0
    control.setView({ id: 'm', label: 'M', space: { ...globe, projection: 'table' } })
    expect(renderer.calls.filter((call) => call.includes('travel'))).toEqual([])
  })

  it('lets bodies jump on a scene too large to travel', () => {
    const records = Object.fromEntries(Array.from({ length: 3 }, (_, i) => [`n${i}`, { id: `n${i}`, attrs: { lat: i, lon: i } }]))
    const renderer = { ...fakeRenderer(records), size: TRAVEL_MAX_NODES + 1 }
    spaceControl(renderer).setView({ id: 'g', label: 'G', space: globe }, { travel: true })
    expect(renderer.calls.filter((call) => call.includes('travel'))).toEqual([])
  })
})

describe('built-in views', () => {

  it('offer the quakes context a map table first and a globe by ?view=globe', () => {
    const views = quakeViews()
    expect(chooseView(views, '')?.id).toBe('table')
    expect(chooseView(views, '?view=globe')?.id).toBe('globe')
    expect(chooseView([], '?view=globe')).toBeUndefined()
  })
})
