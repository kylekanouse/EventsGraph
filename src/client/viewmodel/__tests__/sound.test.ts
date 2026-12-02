import { describe, it, expect } from 'vitest'
import AudioControls, { audioSettings } from '../AudioControls'
import Acknowledgement, { REPEAT_MS } from '../Acknowledgement'
import Semantics from '../Semantics'
import { soundSection } from '../legend'
import { layerRows } from '../paging'
import { NO_VIEWS } from '../views'

describe('AudioControls', () => {

  it('applies and remembers every change; major-only also quietens the background', () => {
    const applied: unknown[] = [], remembered: unknown[] = []
    const audio = new AudioControls({ volume: 0.5 }, (s) => applied.push(s), (p) => remembered.push(p))
    expect(applied[0]).toEqual({ gain: 0.5, minPriority: 1, background: true })
    audio.setMuted(true)
    expect(applied.at(-1)).toEqual({ gain: 0, minPriority: 1, background: true })
    expect(audio.canRepeat).toBe(false)
    audio.setVolume(0.7)
    expect(audio.state.muted).toBe(false)
    audio.setMajorOnly(true)
    expect(applied.at(-1)).toEqual({ gain: 0.7, minPriority: 2, background: false })
    expect(remembered.at(-1)).toEqual({ muted: false, volume: 0.7, majorOnly: true, background: true })
    expect(audioSettings({ muted: false, volume: 3, majorOnly: false, background: false })).toEqual({ gain: 1, minPriority: 1, background: false })
  })
})

describe('Acknowledgement', () => {

  const clock = () => { let now = 0; return { now: () => now, advance: (ms: number) => { now += ms } } }

  it('repeats only the newest waiting occurrence, then the next once it is acknowledged', () => {
    const time = clock(), ack = new Acknowledgement(time.now)
    ack.raise({ id: 'a', kind: 'HubClosed', node: 'h1', answeredBy: 'HubReopened' })
    time.advance(1000)
    ack.raise({ id: 'b', kind: 'SupplierFailed', node: 's1' })
    expect(ack.due()).toBeUndefined()
    time.advance(REPEAT_MS)
    expect(ack.due()?.id).toBe('b')
    expect(ack.due()).toBeUndefined()
    ack.acknowledge('b')
    expect(ack.due()?.id).toBe('a')
  })

  it('is acknowledged by selecting its node, by its pair arriving at the same node, or all at once', () => {
    const ack = new Acknowledgement(() => 0)
    ack.raise({ id: 'a', kind: 'HubClosed', node: 'h1', answeredBy: 'HubReopened' })
    ack.raise({ id: 'b', kind: 'HubClosed', node: 'h2', answeredBy: 'HubReopened' })
    ack.raise({ id: 'c', kind: 'SupplierFailed', node: 's1' })
    ack.arrived('HubReopened', 'h9')
    expect(ack.waiting.map((r) => r.id)).toEqual(['a', 'b', 'c'])
    ack.arrived('HubReopened', 'h1')
    ack.acknowledgeNode('s1')
    expect(ack.waiting.map((r) => r.id)).toEqual(['b'])
    ack.acknowledgeAll()
    expect(ack.waiting).toEqual([])
  })
})

describe('sound in the legend and the headset', () => {

  it('lists each cue form the context can sound with the kinds that sound it, and routine activity as the background', () => {
    const semantics = new Semantics({ id: 'c', label: 'C', streamable: true, params: { type: 'object', properties: {} }, kinds: { activity: [
      { kind: 'Delivery', outcome: 'ok' },
      { kind: 'HubClosed', label: 'Hub closed', outcome: 'error', salience: 'major', direction: 'onset' },
      { kind: 'Quake', outcome: 'ok', salience: { from: 'magnitude', steps: [[4.5, 'notable'], [6, 'major']] } },
    ] } })
    const section = soundSection(semantics, ['Delivery', 'HubClosed', 'Quake'])
    expect(section?.rows.map((row) => row.label)).toEqual(['Hub closed', 'Quake', 'Quake', 'Routine activity'])
    expect(section?.rows[0]).toMatchObject({ cue: { outcome: 'error', salience: 'major', direction: 'onset' } })
    expect(section?.rows.at(-1)?.cue).toBeUndefined()
    expect(soundSection(semantics, [])).toBeUndefined()
  })

  it('offers the sound controls and what waits, first on the headset\'s Layers page', () => {
    const rows = layerRows([], NO_VIEWS, [], { muted: false, majorOnly: false, background: true, waiting: 2 })
    expect(rows.slice(0, 4).map((row) => row.command)).toEqual([{ kind: 'acknowledge' }, { kind: 'sound', muted: true }, { kind: 'sound', majorOnly: true }, { kind: 'sound', background: false }])
    expect(layerRows([], NO_VIEWS, [])).toEqual([])
  })
})
