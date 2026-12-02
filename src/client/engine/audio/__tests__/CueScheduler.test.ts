import { describe, it, expect } from 'vitest'
import CueScheduler, { CueSink, Position, SCHEDULE } from '../CueScheduler'
import type { Cue } from '../../scene/SceneRenderer'

const timbre = { wave: 'sine' as const, partials: [[1, 1]] as Array<[number, number]>, attackMs: 5, decayMs: 100, filterHz: 3000 }

const cue = (priority: number, key: string, ms: number = 400): Cue => ({ notes: [{ hz: 440, atMs: 0, ms }], timbre, gain: 0.3, priority, key })

const recorder = () => {
  const played: Array<{ cue: Cue, at?: Position, gain: number, stopped: boolean }> = []
  const beds: Array<{ level: number, gain: number }> = []
  const sink: CueSink = {
    play: (c, at, gain) => {
      const entry = { cue: c, at, gain, stopped: false }
      played.push(entry)
      return { stop: () => { entry.stopped = true } }
    },
    bed: (level, _at, gain) => { beds.push({ level, gain }) },
  }
  return { sink, played, beds }
}

describe('CueScheduler', () => {

  it('gives a major cue a voice by taking the lowest-priority, oldest one, and never gives a notable cue a major\'s', () => {
    const { sink, played } = recorder(), scheduler = new CueScheduler(sink)
    let now = 0
    for (let i = 0; i < SCHEDULE.voices; i++) { scheduler.offer(cue(i < 2 ? 1 : 2, `k${i}`), undefined, now += 50) }
    expect(scheduler.offer(cue(2, 'major'), undefined, now += 50)).toBe('played')
    expect(played.filter((p) => p.stopped).map((p) => p.cue.key)).toEqual(['k0'])
    expect(scheduler.offer(cue(1, 'late'), undefined, now += 50)).toBe('played')
    expect(played.filter((p) => p.stopped).map((p) => p.cue.key)).toEqual(['k0', 'k1'])
    const majors = new CueScheduler(recorder().sink)
    for (let i = 0; i < SCHEDULE.voices; i++) { majors.offer(cue(2, `m${i}`), undefined, i * 50) }
    expect(majors.offer(cue(1, 'notable'), undefined, 400)).toBe('stolen-none')
  })

  it('merges repeats of one key close together, and keeps a minimum interval within a priority', () => {
    const { sink, played } = recorder(), scheduler = new CueScheduler(sink)
    expect(scheduler.offer(cue(1, 'a'), undefined, 0)).toBe('played')
    expect(scheduler.offer(cue(1, 'b'), undefined, 20)).toBe('thinned')
    expect(scheduler.offer(cue(2, 'c'), undefined, 25)).toBe('played')
    expect(scheduler.offer(cue(1, 'a'), undefined, 100)).toBe('merged')
    expect(scheduler.offer(cue(1, 'a'), undefined, 400)).toBe('played')
    expect(played.map((p) => p.cue.key)).toEqual(['a', 'c', 'a'])
  })

  it('summarises a flood of notable cues into the background, and never floods a major one', () => {
    const { sink } = recorder(), scheduler = new CueScheduler(sink)
    const results = Array.from({ length: SCHEDULE.flood.count + 3 }, (_, i) => scheduler.offer(cue(1, `n${i}`, 10), undefined, i * 100))
    expect(results.filter((r) => r === 'played')).toHaveLength(SCHEDULE.flood.count)
    expect(results.slice(SCHEDULE.flood.count)).toEqual(['flooded', 'flooded', 'flooded'])
    expect(scheduler.offer(cue(2, 'm', 10), undefined, 900)).toBe('played')
  })

  it('thins routine grains evenly to a few a second, then gives way to a bed whose level follows the rate', () => {
    const { sink, played, beds } = recorder(), scheduler = new CueScheduler(sink)
    for (let t = 0; t < 2000; t += 200) { scheduler.offer(cue(0, 'g'), [0, 0, 0], t) }
    const heard = played.filter((p) => p.cue.priority === 0).length
    expect(heard).toBeGreaterThan(3)
    expect(heard).toBeLessThanOrEqual(10)
    for (let t = 2000; t < 4000; t += 20) { scheduler.offer(cue(0, 'g'), [0, 0, 0], t) }
    const quiet = played.filter((p) => p.cue.priority === 0).length
    scheduler.offer(cue(0, 'g'), [0, 0, 0], 4000)
    expect(played.filter((p) => p.cue.priority === 0).length).toBe(quiet)
    expect(beds[beds.length - 1].level).toBeGreaterThan(0)
  })

  it('ducks the background while a major cue sounds', () => {
    const { sink, beds } = recorder(), scheduler = new CueScheduler(sink)
    for (let t = 0; t < 2000; t += 20) { scheduler.offer(cue(0, 'g'), undefined, t) }
    const before = beds[beds.length - 1].gain
    scheduler.offer(cue(2, 'm'), undefined, 2000)
    expect(beds[beds.length - 1].gain).toBeCloseTo(before * SCHEDULE.duck)
    scheduler.tick(5000)
    expect(beds[beds.length - 1].level).toBe(0)
  })

  it('follows the viewer: mute plays nothing and stops what sounds, the floor leaves out lower cues, the background can be off', () => {
    const { sink, played } = recorder(), scheduler = new CueScheduler(sink)
    scheduler.offer(cue(1, 'a'), undefined, 0)
    scheduler.set({ gain: 0, minPriority: 1, background: true }, 10)
    expect(played[0].stopped).toBe(true)
    expect(scheduler.offer(cue(2, 'b'), undefined, 20)).toBe('muted')
    scheduler.set({ gain: 0.5, minPriority: 2, background: false }, 30)
    expect(scheduler.offer(cue(1, 'c'), undefined, 40)).toBe('floored')
    expect(scheduler.offer(cue(0, 'g'), undefined, 50)).toBe('floored')
    expect(scheduler.offer(cue(2, 'd'), undefined, 60)).toBe('played')
    expect(played[played.length - 1].gain).toBe(0.5)
  })
})
