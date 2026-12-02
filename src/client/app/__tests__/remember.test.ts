import { describe, expect, it } from 'vitest'
import { browserMemory } from '../remember'

const fakeStorage = (): Storage => {
  const items = new Map<string, string>()
  return { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => { items.set(k, v) } } as unknown as Storage
}

describe('browserMemory', () => {

  it('remembers the view and layer state per context', () => {
    const storage = fakeStorage(), memory = browserMemory(() => storage)
    memory.save('quakes/live', { view: 'globe', layers: { visible: { drops: false }, opacity: { coastlines: 0.5 }, min: { 'kind:Quake': 4 }, solo: 'agencies:emsc' } })
    expect(memory.load('quakes/live')).toEqual({ view: 'globe', layers: { visible: { drops: false }, opacity: { coastlines: 0.5 }, min: { 'kind:Quake': 4 }, solo: 'agencies:emsc' } })
    expect(memory.load('other/live')).toEqual({})
  })

  it('writes only the view id and layer state, never graph text it is handed', () => {
    const storage = fakeStorage()
    browserMemory(() => storage).save('a/b', { view: 'v', layers: { visible: {}, opacity: {}, min: {} }, label: 'Ward 7 bed 3' } as never)
    expect(storage.getItem('eventsgraph:view:a/b')).not.toContain('Ward 7')
  })

  it('treats unreadable, malformed or blocked storage as nothing remembered', () => {
    const storage = fakeStorage()
    storage.setItem('eventsgraph:view:a/b', '{not json')
    storage.setItem('eventsgraph:view:c/d', JSON.stringify({ view: 3, layers: { visible: { x: 'yes', y: true }, opacity: { z: 'NaN' } } }))
    const memory = browserMemory(() => storage)
    expect(memory.load('a/b')).toEqual({})
    expect(memory.load('c/d')).toEqual({ layers: { visible: { y: true }, opacity: {}, min: {} } })
    const blocked = browserMemory(() => { throw new Error('SecurityError') })
    expect(blocked.load('a/b')).toEqual({})
    expect(() => blocked.save('a/b', {})).not.toThrow()
  })
})

describe('browserMemory for sound', () => {
  it('remembers the sound controls for every context, and ignores what it cannot read', () => {
    const items = new Map<string, string>()
    const storage = { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => { items.set(k, v) } } as unknown as Storage
    const memory = browserMemory(() => storage)
    expect(memory.loadAudio()).toEqual({})
    memory.saveAudio({ muted: true, volume: 0.4, majorOnly: false, background: false })
    expect(memory.loadAudio()).toEqual({ muted: true, volume: 0.4, majorOnly: false, background: false })
    items.set('eventsgraph:audio', '{"muted":"yes","volume":7}')
    expect(memory.loadAudio()).toEqual({})
  })
})
