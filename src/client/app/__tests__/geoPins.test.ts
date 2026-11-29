import { describe, expect, it } from 'vitest'
import { Node } from '../../../contract'
import { NodeHandle, SceneEvent, SceneEvents, emptyChangeSet } from '../../engine/scene/SceneRenderer'
import { GLOBE_RADIUS, declaresGeo, geoPinning, geoPosition } from '../geoPins'

const fakeRenderer = (records: Record<string, Node>) => {
  const listeners = new Map<string, Array<(e: unknown) => void>>()
  const pins: Array<[string, number, number, number]> = []
  return {
    pins,
    records,
    record: (id: string) => records[id],
    nodes: () => Object.keys(records).map((id) => ({ id }) as NodeHandle),
    pinAt: (id: string, x: number, y: number, z: number) => { pins.push([id, x, y, z]) },
    on: <K extends keyof SceneEvents>(event: K, cb: (e: SceneEvents[K]) => void) => {
      listeners.set(event, [...(listeners.get(event) || []), cb as (e: unknown) => void])
      return () => {}
    },
    emit: <K extends keyof SceneEvents>(event: K, e: SceneEvents[K]) => { (listeners.get(event) || []).forEach((cb) => cb(e)) },
  }
}

const changed = (over: Partial<SceneEvent['changes']>): SceneEvent => ({ version: 1, nodes: 0, links: 0, changes: { ...emptyChangeSet(), ...over } })

describe('geographic pinning', () => {

  it('puts the north pole at the top and longitude 0 facing +z, on the globe\'s surface', () => {
    expect(geoPosition(90, 0).map((v) => Math.round(v))).toEqual([0, GLOBE_RADIUS, 0])
    expect(geoPosition(0, 0).map((v) => Math.round(v))).toEqual([0, 0, GLOBE_RADIUS])
    expect(geoPosition(0, 90).map((v) => Math.round(v))).toEqual([GLOBE_RADIUS, 0, 0])
  })

  it('places deeper quakes further inside', () => {
    const shallow = Math.hypot(...geoPosition(10, 20, 10)), deep = Math.hypot(...geoPosition(10, 20, 600))
    expect(deep).toBeLessThan(shallow)
    expect(shallow).toBeLessThan(GLOBE_RADIUS)
  })

  it('is on only for a context that declares lat and lon node fields', () => {
    expect(declaresGeo({ id: 'c', label: 'c', streamable: false, params: { type: 'object', properties: {} }, fields: { node: [{ key: 'lat' }, 'lon'] } })).toBe(true)
    expect(declaresGeo({ id: 'c', label: 'c', streamable: false, params: { type: 'object', properties: {} }, fields: { node: ['lat'] } })).toBe(false)
    expect(declaresGeo(undefined)).toBe(false)
  })

  it('pins nodes that carry a position, again only when it changes, and leaves the rest to the layout', () => {
    const renderer = fakeRenderer({
      q: { id: 'q', attrs: { lat: 0, lon: 90, depthKm: 0 } },
      region: { id: 'region' },
    })
    const pinning = geoPinning(renderer)
    renderer.emit('loaded', changed({}))
    expect(renderer.pins).toEqual([])

    pinning.setEnabled(true)
    expect(renderer.pins.map(([id]) => id)).toEqual(['q'])

    renderer.emit('changed', changed({ updatedNodes: ['q'] }))
    expect(renderer.pins).toHaveLength(1)

    renderer.records.q = { id: 'q', attrs: { lat: 1, lon: 90, depthKm: 0 } }
    renderer.emit('changed', changed({ updatedNodes: ['q'] }))
    expect(renderer.pins).toHaveLength(2)
  })
})
