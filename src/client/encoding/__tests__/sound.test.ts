import { describe, it, expect } from 'vitest'
import { cueForm } from '../../viewmodel/expression/lexicon'
import { cueOf, grainOf, timbreOf } from '../sound'
import { DEFAULT_THEME } from '../../theme'
import { meaningEncoding } from '../meaningEncoding'
import Semantics from '../../viewmodel/Semantics'

const sound = DEFAULT_THEME.sound

describe('the sound lexicon and its cues', () => {

  it('has no cue for a routine occurrence, two notes for notable and three, repeating, for major', () => {
    expect(cueForm({ outcome: 'ok', salience: 'routine' })).toBeUndefined()
    expect(cueForm({ outcome: 'error', salience: 'notable', direction: 'onset' })).toEqual({ salience: 'notable', notes: 2, harmony: 'error', contour: 'falling', rough: true, repeats: false })
    expect(cueForm({ outcome: 'ok', salience: 'major', direction: 'recovery' })).toMatchObject({ notes: 3, contour: 'rising', rough: false, repeats: true })
    expect(cueForm({ outcome: 'warning', salience: 'notable' })).toMatchObject({ contour: 'interval', harmony: 'warning' })
  })

  it('falls for an onset and rises for its recovery by the outcome\'s interval, and sounds an undirected interval together', () => {
    const onset = cueOf(cueForm({ outcome: 'ok', salience: 'notable', direction: 'onset' })!, sound, 1, 0, 'k')
    const recovery = cueOf(cueForm({ outcome: 'ok', salience: 'notable', direction: 'recovery' })!, sound, 1, 0, 'k')
    const ratio = 2 ** (sound.semitones.ok / 12)
    expect(onset.notes.map((n) => n.hz)).toEqual([sound.pitchHz * ratio, sound.pitchHz])
    expect(recovery.notes.map((n) => n.hz)).toEqual([sound.pitchHz, sound.pitchHz * ratio])
    expect(onset.notes[1].atMs).toBeGreaterThan(0)
    const together = cueOf(cueForm({ outcome: 'warning', salience: 'notable' })!, sound, 1, 0, 'k')
    expect(together.notes.map((n) => n.atMs)).toEqual([0, 0])
  })

  it('is rough for an error, repeats for major, and is louder within its tier as magnitude grows, never past the next tier', () => {
    const error = cueOf(cueForm({ outcome: 'error', salience: 'major' })!, sound, 2, 1, 'k')
    expect([error.roughnessHz, error.repeatMs, error.priority]).toEqual([sound.roughnessHz, sound.repeatMs, 2])
    const loudNotable = cueOf(cueForm({ outcome: 'ok', salience: 'notable' })!, sound, 1, 1, 'k').gain
    const quietMajor = cueOf(cueForm({ outcome: 'ok', salience: 'major' })!, sound, 1, 0, 'k').gain
    expect(loudNotable).toBeLessThan(quietMajor)
    expect(grainOf(sound, 1, 'g').gain).toBeLessThan(cueOf(cueForm({ outcome: 'ok', salience: 'notable' })!, sound, 1, 0, 'k').gain)
  })

  it('gives each type a voice, wrapping past the set\'s size, and keeps the system voice apart', () => {
    expect(timbreOf(sound, 1)).toBe(sound.voices[0])
    expect(timbreOf(sound, sound.voices.length + 1)).toBe(sound.voices[0])
    expect(sound.voices).not.toContain(timbreOf(sound, 'system'))
  })

  it('cues every activity from meaning: a grain for routine, a priority voice above it, merged by meaning and place', () => {
    const semantics = new Semantics({ id: 'c', label: 'C', streamable: true, params: { type: 'object', properties: {} }, kinds: { activity: [{ kind: 'Ping', outcome: 'ok' }, { kind: 'Down', outcome: 'error', salience: 'major', direction: 'onset' }] } })
    const encode = meaningEncoding(semantics)
    const context = { kind: 'Server', color: [1, 1, 1] as [number, number, number], size: 4, onNode: true }
    expect(encode.activity({ id: 'a', kind: 'Ping', node: 'n' }, context).cue?.priority).toBe(0)
    const down = encode.activity({ id: 'b', kind: 'Down', node: 'n' }, context).cue
    expect([down?.priority, down?.key, down?.repeatMs]).toEqual([2, 'error.major.onset@n', sound.repeatMs])
  })
})
