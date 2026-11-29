import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Activity, Node, Payload, PayloadSchema, validateDelta, validateSnapshot } from '../../../../../contract'
import OracleRegistry from '../../../OracleRegistry'
import QuakeHub from '../QuakeHub'
import { createQuakesOracle } from '../quakes'
import { FakeApis, emscSimeulue, emscVanuatu, usgsAlaska, usgsSimeulue, usgsVanuatu } from './fixtures'

const NOW = Date.parse('2026-11-29T01:00:00Z')

// What a viewer would hold after these payloads, checking each against the contract and the graph rules on the way.
const replay = (payloads: Payload[]): { nodes: Map<string, Node>, links: Set<string>, activities: Activity[] } => {
  let nodes = new Map<string, Node>(), links = new Set<string>()
  const activities: Activity[] = []
  payloads.forEach((payload) => {
    PayloadSchema.parse(payload)
    if (payload.type === 'snapshot') {
      expect(validateSnapshot(payload.graph)).toBeUndefined()
      nodes = new Map(payload.graph.nodes.map((node) => [node.id, node]))
      links = new Set(payload.graph.links.map((link) => `${link.source}→${link.target}`))
    }
    if (payload.type === 'delta') {
      const { delta } = payload
      expect(validateDelta(delta, (id) => nodes.has(id))).toBeUndefined()
      delta.removeLinks?.forEach((link) => links.delete(`${link.source}→${link.target}`))
      delta.removeNodes?.forEach((id) => {
        nodes.delete(id)
        ;[...links].filter((key) => key.startsWith(`${id}→`) || key.endsWith(`→${id}`)).forEach((key) => links.delete(key))
      })
      delta.upsertNodes?.forEach((node) => nodes.set(node.id, node))
      delta.upsertLinks?.forEach((link) => links.add(`${link.source}→${link.target}`))
    }
    if (payload.type === 'activity') {
      expect(nodes.has(payload.activity.node as string)).toBe(true)
      activities.push(payload.activity)
    }
  })
  return { nodes, links, activities }
}

let apis: FakeApis, hub: QuakeHub, payloads: Payload[], unsubscribe: () => void

const open = async (): Promise<void> => {
  hub = new QuakeHub({ apis })
  payloads = []
  unsubscribe = hub.subscribe((payload) => payloads.push(payload), 'first')
  await vi.advanceTimersByTimeAsync(0)
}

const held = () => replay(payloads)

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
  apis = new FakeApis()
  apis.usgs = [usgsVanuatu, usgsAlaska]
  apis.emsc = [emscVanuatu, emscSimeulue]
  apis.answers.set('us6000ue7w', { emscSourceId: '2096890', misfit: 0 })
})

afterEach(() => {
  unsubscribe?.()
  vi.useRealTimers()
})

describe('QuakeHub', () => {

  it('serves one world: a quake both agencies report is one node, attributed to both', async () => {
    await open()
    expect(payloads[0]).toEqual({ type: 'progress', progress: 0 })
    const { nodes, links } = held()

    expect(nodes.get('Quake:usgs:us6000ue7w')?.attrs).toMatchObject({
      lens: 'both', sources: 'USGS + EMSC', magnitude: 4.8, depthKm: 10, region: 'Vanuatu Region', nearestPlace: '204 km E of Sola, Vanuatu',
      usgsId: 'us6000ue7w', emscId: '20261128_0000382', impact: 'none', health: 'ok', match: 'EMSC EventID (misfit 0.00)',
    })
    expect(nodes.get('Quake:usgs:test-ak-1')?.attrs).toMatchObject({ lens: 'usgs', inEmsc: false })
    expect(nodes.get('Quake:emsc:20261129_0000008')?.attrs).toMatchObject({ lens: 'emsc', inUsgs: false })
    expect([...nodes.values()].filter((node) => node.kind === 'Quake')).toHaveLength(3)

    expect(links.has('Quake:usgs:us6000ue7w→Region:VANUATU REGION')).toBe(true)
    // USGS says "us" and EMSC says "NEIC": one centre, one link.
    expect(links.has('Quake:usgs:us6000ue7w→Agency:NEIC')).toBe(true)
    expect(nodes.get('Agency:NEIC')?.label).toBe('USGS NEIC')
    // A region sits where its quakes are.
    expect(nodes.get('Region:VANUATU REGION')?.attrs).toMatchObject({ lat: -13.8795, lon: 169.4471 })
    expect(nodes.get('Feed:usgs')?.attrs).toMatchObject({ status: 'live', health: 'ok', connected: true, records: 2 })

    // Only quakes from magnitude 4.5 are sent to EventID.
    expect(apis.calls.filter((call) => call.startsWith('eventId'))).toEqual(['eventId us6000ue7w'])
  })

  it('announces a new quake, a revised magnitude, and a quake a second agency now reports, under its first id', async () => {
    apis.usgs = [usgsAlaska]
    apis.emsc = [emscSimeulue]
    await open()
    expect(held().nodes.has('Quake:emsc:20261129_0000008')).toBe(true)

    apis.usgs = [{ ...usgsAlaska, magnitude: 3.4 }, usgsSimeulue, usgsVanuatu]
    await vi.advanceTimersByTimeAsync(60000)
    const { nodes, activities } = held()

    expect(nodes.has('Quake:usgs:test-us-simeulue')).toBe(false)
    const simeulue = nodes.get('Quake:emsc:20261129_0000008')?.attrs
    expect(simeulue).toMatchObject({ lens: 'both', health: 'warning', impact: 'yellow', tsunami: true, usgsId: 'test-us-simeulue' })
    expect(simeulue?.match).toMatch(/^EventID rule, run here \(misfit 0\.\d\d\)$/)
    expect(simeulue?.conflict).toBe('magnitude: USGS 3.9 vs EMSC 3.6')
    expect(activities.map((a) => [a.kind, a.node])).toEqual([
      ['QuakeRevised', 'Quake:usgs:test-ak-1'],
      ['QuakeMerged', 'Quake:emsc:20261129_0000008'],
      ['QuakeDetected', 'Quake:usgs:us6000ue7w'],
    ])
  })

  it('keeps the older id when EventID matches two quakes already on screen, and says which it absorbed', async () => {
    apis.usgs = [usgsVanuatu]
    apis.emsc = [{ ...emscVanuatu, time: emscVanuatu.time + 120000 }]
    let answer: (value: { emscSourceId: string, misfit: number }) => void = () => {}
    apis.eventIdForUsgs = () => new Promise((resolve) => { answer = resolve })
    await open()
    expect([...held().nodes.keys()].filter((id) => id.startsWith('Quake:'))).toEqual(['Quake:usgs:us6000ue7w', 'Quake:emsc:20261128_0000382'])

    answer({ emscSourceId: '2096890', misfit: 1.2 })
    await vi.advanceTimersByTimeAsync(0)
    const merge = payloads.find((p) => p.type === 'delta' && p.delta.removeNodes?.includes('Quake:emsc:20261128_0000382'))
    expect(merge?.type === 'delta' && merge.delta.upsertNodes?.find((n) => n.id === 'Quake:usgs:us6000ue7w')?.attrs).toMatchObject({ lens: 'both' })
    expect(merge?.type === 'delta' && merge.identity).toEqual([{ type: 'merged', from: 'Quake:emsc:20261128_0000382', into: 'Quake:usgs:us6000ue7w' }])
    expect(held().activities.map((a) => [a.kind, a.node])).toContainEqual(['QuakeMerged', 'Quake:usgs:us6000ue7w'])

    const after = payloads.length
    await vi.advanceTimersByTimeAsync(60000)
    expect(payloads.slice(after).some((p) => p.type === 'delta' && p.identity)).toBe(false)
  })

  it('retracts exactly what a disconnected agency contributed, and polls it again on reconnect', async () => {
    await open()
    expect(hub.setConnected('emsc', false)).toMatch(/retracted/)
    let { nodes } = held()
    expect(nodes.has('Quake:emsc:20261129_0000008')).toBe(false)
    expect([...nodes.values()].some((node) => node.kind === 'Region')).toBe(false)
    expect(nodes.get('Quake:usgs:us6000ue7w')?.attrs).toMatchObject({ lens: 'usgs', inEmsc: false })
    expect(nodes.get('Quake:usgs:test-ak-1')).toBeDefined()
    expect(nodes.get('Feed:emsc')?.attrs).toMatchObject({ connected: false, status: 'disconnected', health: 'inactive' })

    const polls = apis.calls.filter((call) => call === 'emscRecent').length
    await vi.advanceTimersByTimeAsync(60000)
    expect(apis.calls.filter((call) => call === 'emscRecent').length).toBe(polls)

    hub.setConnected('emsc', true)
    await vi.advanceTimersByTimeAsync(0)
    ;({ nodes } = held())
    expect(apis.calls.filter((call) => call === 'emscRecent').length).toBe(polls + 1)
    expect(nodes.get('Quake:usgs:us6000ue7w')?.attrs?.lens).toBe('both')
    expect(nodes.has('Quake:emsc:20261129_0000008')).toBe(true)
  })

  it('decomposes Nearby into one query per agency and merges the answers like any report', async () => {
    await open()
    const before = held().activities.length
    const usgsAround = { ...usgsAlaska, id: 'test-ak-2', time: usgsAlaska.time - 86400000, lat: 61.3, magnitude: 2.9 }
    apis.usgsAround = [usgsAround, usgsAlaska]
    apis.emscAround = [{ ...emscSimeulue, id: 'test-emsc-ak-2', sourceId: '1', region: 'SOUTHERN ALASKA', locator: 'AK', time: usgsAround.time + 1500, lat: 61.31, lon: -150.1, magnitude: 3.0 }]

    const text = await hub.nearby('Quake:usgs:test-ak-1', 300, 'first')

    expect(text).toBe('Nearby (300 km, 30 days): USGS 2, EMSC 1; 1 quake new to your scene')
    expect(apis.calls).toContain('usgsNearby 300')
    expect(apis.calls).toContain('emscNearby 300')
    const { nodes, activities } = held()
    expect(nodes.get('Quake:usgs:test-ak-2')?.attrs).toMatchObject({ lens: 'both', region: 'Southern Alaska', overlay: true })
    expect(nodes.get('Quake:usgs:test-ak-1')?.attrs?.overlay).toBeUndefined()
    expect(activities.slice(before).map((a) => a.kind)).toEqual(['NearbyRequested', 'QuakeFound', 'NearbyCompleted'])
  })

  it('keeps one viewer\'s Nearby answers out of every other viewer\'s scene, and ends them with that viewer\'s feed', async () => {
    await open()
    const other: Payload[] = []
    const stopOther = hub.subscribe((payload) => other.push(payload), 'second')
    apis.usgsAround = [{ ...usgsAlaska, id: 'test-ak-2', lat: 61.3, magnitude: 2.9 }]

    await hub.nearby('Quake:usgs:test-ak-1', 300, 'first')
    expect(held().nodes.has('Quake:usgs:test-ak-2')).toBe(true)
    expect(other.map((p) => p.type)).toEqual(['snapshot'])
    await expect(hub.nearby('Quake:usgs:test-ak-2', 300, 'second')).rejects.toThrow(/runs on an earthquake/)

    await vi.advanceTimersByTimeAsync(60000)
    expect(replay(other).nodes.has('Quake:usgs:test-ak-2')).toBe(false)
    expect(held().nodes.has('Quake:usgs:test-ak-2')).toBe(true)

    unsubscribe()
    payloads = []
    unsubscribe = hub.subscribe((payload) => payloads.push(payload), 'first')
    expect(held().nodes.has('Quake:usgs:test-ak-2')).toBe(false)
    stopOther()
  })

  it('refuses Nearby for a viewer without the feed open', async () => {
    await open()
    await expect(hub.nearby('Quake:usgs:test-ak-1', 300, 'nobody')).rejects.toThrow(/viewer with the quakes feed open/)
  })

  it('shows a failing agency on its feed node while the other carries on', async () => {
    apis.failUsgs = 'earthquake.usgs.gov answered 503'
    await open()
    const { nodes } = held()
    expect(nodes.get('Feed:usgs')?.attrs).toMatchObject({ status: 'failed', health: 'critical', lastError: 'earthquake.usgs.gov answered 503' })
    expect(nodes.get('Quake:emsc:20261129_0000008')).toBeDefined()

    await vi.advanceTimersByTimeAsync(60000)
    expect(held().activities.map((a) => [a.kind, a.node])).toContainEqual(['FeedFailed', 'Feed:usgs'])
  })

  it('stops polling when the last viewer leaves, and starts afresh for the next, keeping EventID\'s answers', async () => {
    await open()
    unsubscribe()
    const calls = apis.calls.length
    await vi.advanceTimersByTimeAsync(180000)
    expect(apis.calls.length).toBe(calls)

    const later: Payload[] = []
    unsubscribe = hub.subscribe((payload) => later.push(payload))
    await vi.advanceTimersByTimeAsync(0)
    expect(later.map((p) => p.type)).toEqual(['progress', 'snapshot'])
    expect(replay(later).nodes.get('Quake:usgs:us6000ue7w')?.attrs?.match).toBe('EMSC EventID (misfit 0.00)')
    expect(apis.calls.filter((call) => call.startsWith('eventId'))).toHaveLength(1)
  })

  it('gives a second viewer the current world at once', async () => {
    await open()
    const second: Payload[] = []
    const stop = hub.subscribe((payload) => second.push(payload))
    expect(second.map((p) => p.type)).toEqual(['snapshot'])
    expect(replay(second).nodes.size).toBe(held().nodes.size)
    stop()
  })
})

describe('the quakes oracle', () => {

  const setup = async () => {
    hub = new QuakeHub({ apis })
    unsubscribe = () => {}
    const registry = new OracleRegistry()
    registry.register(createQuakesOracle(hub))
    const received: Payload[] = []
    const close = await (await registry.prepare({ oracle: 'quakes', context: 'live', params: {} })).start((payload) => received.push(payload), undefined, { session: 's', feed: 'f' })
    await vi.advanceTimersByTimeAsync(0)
    const run = async (action: string, node: string, params: Record<string, unknown> = {}) => {
      const target = replay(received).nodes.get(node)
      const prepared = await registry.prepareAction({ oracleId: 'quakes', contextId: 'live' }, { feed: 'f', action, target: { node }, params }, target, { session: 's', by: 'viewer' })
      return prepared.run()
    }
    return { registry, received, close, run }
  }

  it('passes the feed boundary with every declared attr intact', async () => {
    const { registry, received, close } = await setup()
    expect(registry.listManifests().map((m) => m.oracle.id)).toEqual(['quakes'])
    const quake = replay(received).nodes.get('Quake:usgs:us6000ue7w')
    expect(Object.keys(quake?.attrs || {})).toEqual(expect.arrayContaining(['lens', 'lat', 'lon', 'depthKm', 'sources', 'match', 'usgsId', 'emscId']))
    close()
  })

  it('answers describe with each agency\'s report side by side', async () => {
    const { run, close } = await setup()
    const result = await run('describe', 'Quake:usgs:us6000ue7w')
    expect(result.type).toBe('details')
    const sections = result.type === 'details' ? result.details.sections : []
    expect(sections.map((s) => s.title)).toEqual(['Merged', 'USGS', 'EMSC', 'At the agencies'])
    expect(sections[3]).toEqual({ title: 'At the agencies', links: [
      { title: 'USGS event page', url: 'https://earthquake.usgs.gov/earthquakes/eventpage/us6000ue7w' },
      { title: 'EMSC event page', url: 'https://www.seismicportal.eu/eventdetails.html?unid=20261128_0000382' },
    ] })
    close()
  })

  it('runs Nearby with its default radius, and refuses it on anything but a quake', async () => {
    const { run, close } = await setup()
    expect(await run('nearby', 'Quake:usgs:test-ak-1')).toEqual({ type: 'message', text: expect.stringMatching(/^Nearby \(300 km, 30 days\)/) })
    await expect(run('nearby', 'Region:VANUATU REGION')).rejects.toThrow(/does not apply/)
    close()
  })

  it('leaves disconnecting an agency to the operator, as a control', async () => {
    const { registry, run, received, close } = await setup()
    await expect(run('disconnect', 'Feed:emsc')).rejects.toThrow(/declares no action disconnect/)
    expect(registry.listManifests()[0].contexts[0]).not.toHaveProperty('controls')
    expect(registry.listControls()).toEqual([{ oracle: 'quakes', context: 'live', controls: [expect.objectContaining({ id: 'disconnect' }), expect.objectContaining({ id: 'reconnect' })] }])

    await expect(registry.runControl('quakes', 'live', 'disconnect', { agency: 'gfz' }, { by: 'operator' })).rejects.toThrow(/agency/)
    await expect(registry.runControl('quakes', 'live', 'disconnect', { agency: 'emsc' }, { by: 'viewer' } as never)).rejects.toThrow(/only the operator/)
    expect(await registry.runControl('quakes', 'live', 'disconnect', { agency: 'emsc' }, { by: 'operator' })).toBe('EMSC disconnected; its reports are retracted')
    expect(replay(received).nodes.get('Feed:emsc')?.attrs?.connected).toBe(false)
    expect(await registry.runControl('quakes', 'live', 'reconnect', { agency: 'emsc' }, { by: 'operator' })).toBe('EMSC reconnected; polling it now')
    close()
  })

  it('runs Nearby for the viewer whose feed asked', async () => {
    const { run, received, close } = await setup()
    apis.usgsAround = [{ ...usgsAlaska, id: 'test-ak-2', lat: 61.3, magnitude: 2.9 }]
    await run('nearby', 'Quake:usgs:test-ak-1')
    expect(replay(received).nodes.get('Quake:usgs:test-ak-2')?.attrs?.overlay).toBe(true)
    expect(await run('describe', 'Quake:usgs:test-ak-2')).toMatchObject({ type: 'details' })
    close()
  })
})
