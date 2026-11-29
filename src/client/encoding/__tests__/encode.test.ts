import { describe, it, expect, vi } from 'vitest'
import { Color } from 'three'
import { createProfileEncoding, mapValue } from '../encode'
import { createDefaultEncoding } from '../../engine/render/defaultEncoding'
import { EncodingProfile } from '../../../contract'

const hex = (rgb: number[]): string => new Color(rgb[0], rgb[1], rgb[2]).getHexString()

const linkContext = { kind: 'service', color: [0.5, 0.5, 0.5] as [number, number, number], size: 4, onNode: false }
const nodeContext = { ...linkContext, onNode: true }

const profile: EncodingProfile = {
  nodes: [
    { color: '#111111' },
    { match: { kind: 'service' }, color: { from: 'attrs.status', map: { ok: '#3fb950', down: '#f85149' }, default: '#8b949e' }, size: { from: 'attrs.weight', domain: [0, 10], range: [2, 12] }, charge: -100 },
  ],
  links: [{ match: { kind: 'calls' }, distance: 40 }],
  activities: [
    { match: { kind: 'request' }, particle: { color: '#58a6ff', width: 3, speed: { from: 'magnitude', range: [0.01, 0.02] } }, sound: { url: './a.ogg', volume: { from: 'magnitude', range: [0, 1] } } },
    { match: { kind: 'error' }, pulse: { color: '#f85149', scale: 2, decayMs: 800 } },
  ],
}

describe('mapValue', () => {

  it('maps a value from its domain onto the range, clamping outside it', () => {
    expect(mapValue({ from: 'val', domain: [0, 10], range: [0, 100] }, { val: 5 })).toBe(50)
    expect(mapValue({ from: 'val', domain: [0, 10], range: [0, 100] }, { val: 20 })).toBe(100)
    expect(mapValue({ from: 'val', scale: 'sqrt', domain: [0, 100], range: [0, 10] }, { val: 25 })).toBe(5)
  })

  it('reads attrs and gives nothing for a missing or non-numeric value', () => {
    expect(mapValue({ from: 'attrs.w', range: [0, 2] }, { attrs: { w: 0.5 } })).toBe(1)
    expect(mapValue({ from: 'attrs.w', range: [0, 2] }, {})).toBeUndefined()
    expect(mapValue({ from: 'attrs.w', range: [0, 2] }, { attrs: { w: 'x' } })).toBeUndefined()
  })
})

describe('createProfileEncoding', () => {

  const encoding = createProfileEncoding(profile)

  it('maps label emphasis like any number channel', () => {
    const encoding = createProfileEncoding({ nodes: [{ match: { kind: 'quake' }, emphasis: { from: 'attrs.magnitude', domain: [3, 7], range: [0, 4] } }] })
    expect(encoding.node({ id: 'q', kind: 'quake', attrs: { magnitude: 6 } } as never).emphasis).toBe(3)
    expect(encoding.node({ id: 'r', kind: 'region' } as never).emphasis).toBeUndefined()
  })

  it('applies matching rules in order, later ones overriding earlier ones', () => {
    const ok = encoding.node({ id: 'a', kind: 'service', attrs: { status: 'ok', weight: 5 } })
    expect(hex(ok.color)).toBe('3fb950')
    expect(ok.size).toBe(7)
    expect(ok.charge).toBe(-100)

    expect(hex(encoding.node({ id: 'b', kind: 'service', attrs: { status: 'unknown' } }).color)).toBe('8b949e')
    expect(hex(encoding.node({ id: 'c', kind: 'provider' }).color)).toBe('111111')
  })

  it('keeps the fallback for channels no rule sets', () => {
    const fallback = createDefaultEncoding()
    const node = { id: 'p', kind: 'provider', val: 3 }
    expect(encoding.node(node).size).toBe(fallback.node(node).size)
    expect(encoding.node(node).charge).toBeUndefined()
    expect(encoding.link({ source: 'a', target: 'b', kind: 'calls' }).distance).toBe(40)
    expect(encoding.link({ source: 'a', target: 'b' }).distance).toBeUndefined()
  })

  it('turns a particle speed into a duration and a width into a radius, on links only', () => {
    const fast = encoding.activity({ id: '1', kind: 'request', magnitude: 1 }, linkContext)
    const slow = encoding.activity({ id: '2', kind: 'request', magnitude: 0 }, linkContext)
    expect(fast.durationMs).toBeCloseTo(1000 / 60 / 0.02)
    expect(slow.durationMs).toBeCloseTo(1000 / 60 / 0.01)
    expect(fast.radius).toBe(1.5)
    expect(hex(fast.color)).toBe('58a6ff')
    expect(fast.sound).toEqual({ url: './a.ogg', volume: 1 })
  })

  it('shapes a pulse on a node from the node\'s size', () => {
    const pulse = encoding.activity({ id: '3', kind: 'error', node: 'a' }, nodeContext)
    expect(pulse.radius).toBe(8)
    expect(pulse.durationMs).toBe(800)
    expect(hex(pulse.color)).toBe('f85149')
  })

  it('lets an activity\'s own duration win', () => {
    expect(encoding.activity({ id: '4', kind: 'request', magnitude: 1, durationMs: 250 }, linkContext).durationMs).toBe(250)
  })

  it('ignores a colour it cannot read instead of reusing the last one', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const odd = createProfileEncoding({ nodes: [{ color: 'red' }, { color: 'not-a-colour' }] })
    expect(hex(odd.node({ id: 'x' }).color)).toBe('ff0000')
    warn.mockRestore()
  })
})
