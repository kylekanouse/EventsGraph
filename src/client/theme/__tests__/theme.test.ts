import { describe, it, expect } from 'vitest'
import { DARK, THEMES, readTheme } from '../index'
import { oklch } from '../oklch'
import { RESERVED_HUES, partitionProblems, rangesOverlap } from '../partition'
import { COLOUR_ROLES, IDENTITY_ROLES } from '../../viewmodel/expression/roles'

describe('themes', () => {

  it.each(THEMES.map((theme) => [theme.id, theme] as const))('%s has a colour for every role the viewer names', (_id, theme) => {
    expect([...COLOUR_ROLES, ...IDENTITY_ROLES].filter((role) => !theme.has(role))).toEqual([])
  })

  it.each(THEMES.map((theme) => [theme.id, theme] as const))('%s keeps the colour partition', (_id, theme) => {
    expect(partitionProblems(theme)).toEqual([])
  })

  it('reports an identity or a ground colour that borrows a reserved hue', () => {
    const { theme } = readTheme('bad', 'Bad', {
      semantic: { $type: 'color', error: { $value: { colorSpace: 'srgb', components: [0.9725, 0.3176, 0.2863] } }, warning: { $value: { colorSpace: 'srgb', components: [0.8235, 0.6, 0.1333] } }, recovery: { $value: { colorSpace: 'srgb', components: [0.2471, 0.7255, 0.3137] } }, unknown: { $value: { colorSpace: 'srgb', components: [0.5451, 0.5804, 0.6196] } } },
      focus: { $type: 'color', $value: { colorSpace: 'srgb', components: [0.9412, 0.3137, 0.9412] } },
      identity: { $type: 'color', 1: { $value: { colorSpace: 'srgb', components: [0.95, 0.3, 0.28] } } },
      ground: { $type: 'color', land: { $value: { colorSpace: 'srgb', components: [0.2471, 0.4196, 0.2902] } } },
    })
    const problems = theme ? partitionProblems(theme) : ['unread']
    expect(problems.some((p) => p.startsWith('bad: identity.1 hue') && p.includes('semantic.error'))).toBe(true)
    expect(problems).toContain('bad: ground.land borrows the semantic.recovery hue range')
  })

  it('reserved hue ranges never overlap', () => {
    const overlaps = RESERVED_HUES.flatMap((a, i) => RESERVED_HUES.slice(i + 1).filter((b) => rangesOverlap(a, b)).map((b) => `${a.role} / ${b.role}`))
    expect(overlaps).toEqual([])
  })

  it('reads the dark theme with the exact values the viewer drew before', () => {
    expect(DARK.hex('semantic.error')).toBe('#f85149')
    expect(DARK.hex('semantic.warning')).toBe('#d29922')
    expect(DARK.hex('semantic.unknown')).toBe('#8b949e')
    expect(DARK.rgb('semantic.error')).toEqual([248 / 255, 81 / 255, 73 / 255])
  })

  it('gives the scene linear-light values, as three.js does for a CSS colour', () => {
    expect(DARK.linear('semantic.error').map((c) => c.toFixed(4))).toEqual(['0.9387', '0.0823', '0.0666'])
  })

  it('refuses colours it cannot read exactly, and says why', () => {
    expect(readTheme('t', 'T', { a: { $type: 'color', $value: { colorSpace: 'oklch', components: [0.7, 0.2, 30] } } }).problems)
      .toEqual(['a: colour space oklch is not read; use srgb'])
    expect(readTheme('t', 'T', { a: { $type: 'color', $value: { colorSpace: 'srgb', components: [1, 0, 0], hex: '#00ff00' } } }).problems)
      .toEqual(['a: hex and components disagree'])
    expect(readTheme('t', 'T', { a: { $value: 3 } }).problems).toEqual(['a: type undefined is not read'])
  })

  it('inherits a group type, and names a role by its path', () => {
    const { theme } = readTheme('t', 'T', { g: { $type: 'color', inner: { x: { $value: { colorSpace: 'srgb', components: [0, 0, 1] } } } } })
    expect(theme?.roles).toEqual(['g.inner.x'])
    expect(theme?.hex('g.inner.x')).toBe('#0000ff')
    expect(() => theme?.rgb('missing')).toThrow('Theme t has no colour for missing')
  })

  it('places sRGB red where OKLCH puts it', () => {
    const { l, c, h } = oklch([1, 0, 0])
    expect([l.toFixed(3), c.toFixed(3), h.toFixed(1)]).toEqual(['0.628', '0.258', '29.2'])
  })
})

describe('sound theme', () => {
  it('gives the lexicon a voice set and a system voice, and refuses one it cannot play', () => {
    expect(DARK.sound.voices.length).toBeGreaterThan(1)
    expect(DARK.sound.system.name).toBe('system')
    const colours = { semantic: { $type: 'color', error: { $value: { colorSpace: 'srgb', components: [1, 0, 0] } } } }
    expect(readTheme('x', 'X', colours, { ...DARK.sound, voices: [] }).problems).toContain('sound.voices: at least one timbre')
    expect(readTheme('x', 'X', colours, { ...DARK.sound, system: { ...DARK.sound.system, wave: 'noise' } }).problems).toContain('sound.system: wave is sine, triangle, square or sawtooth')
  })
})
