import { describe, expect, it } from 'vitest'
import { exact } from '../domain/exact'
import { GrowthRaceEvent, compareGrowth, growthRace, growthValue } from '../domain/growthRace'
import { ModularMapEvent, modularMap } from '../domain/modularMap'
import { finished } from '../domain/process'

const run = <E>(process: { step(): E[], stepCount: number, length: number }): E[][] => {
  const steps: E[][] = []
  while (process.stepCount < process.length) { steps.push(process.step()) }
  return steps
}

describe('exact values', () => {

  it('hold every digit, and their size as a power of ten', () => {
    const big = exact(2n ** 100n)
    expect(big.digits).toBe(31)
    expect(big.log10).toBeCloseTo(100 * Math.log10(2), 10)
    expect(big.text()).toBe('1267650600228229401496703205376')
    expect(big.text(10)).toBe('1.26… × 10^30 (31 digits)')
    expect(exact(1n).log10).toBe(0)
    expect(exact(999n).text()).toBe('999')
  })

  it('stay finite far beyond what a double holds', () => {
    let f = 1n
    for (let k = 2n; k <= 200n; k++) { f *= k }
    const e = exact(f)
    expect(e.digits).toBe(375)
    expect(Number.isFinite(e.log10)).toBe(true)
    expect(e.log10).toBeCloseTo(374.897, 3)
    expect(e.text(40)).toBe('7.88… × 10^374 (375 digits)')
  })

  it('refuse zero and negative values', () => {
    expect(() => exact(0n)).toThrow(RangeError)
    expect(() => exact(-5n)).toThrow(RangeError)
  })
})

describe('a modular map on a circle', () => {

  it('sends each residue to m times itself mod n, with no chord at a fixed point', () => {
    const map = modularMap(10, 2)
    const steps = run(map)
    expect(steps).toHaveLength(10)
    expect(steps[0]).toEqual([{ type: 'FixedPoint', residue: 0 }])
    expect(steps[3]).toEqual([{ type: 'ChordDrawn', from: 3, to: 6 }])
    expect(steps[7]).toEqual([{ type: 'ChordDrawn', from: 7, to: 4 }])
    expect(steps[9]).toEqual([{ type: 'ChordDrawn', from: 9, to: 8 }, { type: 'Completed', n: 10, m: 2 }])
    const state = map.state()
    expect([0, 1, 2, 4, 5].map((k) => state.preimages(k))).toEqual([1, 0, 2, 2, 0])
    expect(finished(map)).toBe(true)
    expect(map.step()).toEqual([])
  })

  it('finds every fixed point: k with (m − 1)·k ≡ 0 mod n', () => {
    const fixed = run(modularMap(12, 4)).flat().filter((e): e is Extract<ModularMapEvent, { type: 'FixedPoint' }> => e.type === 'FixedPoint').map((e) => e.residue)
    expect(fixed).toEqual([0, 4, 8])
  })

  it('repeats exactly after a reset', () => {
    const map = modularMap(200, 3)
    const first = run(map)
    map.reset()
    expect(map.stepCount).toBe(0)
    expect(map.state().drawn).toBe(0)
    expect(run(map)).toEqual(first)
  })

  it('keeps the multiplier from 2 to n − 1 and n within the cap', () => {
    expect(() => modularMap(10, 10)).toThrow(RangeError)
    expect(() => modularMap(10, 1)).toThrow(RangeError)
    expect(() => modularMap(501, 2)).toThrow(RangeError)
    expect(() => modularMap(10, 2.5)).toThrow(RangeError)
  })
})

describe('the growth race', () => {

  const overtakes = (events: GrowthRaceEvent[]): string[] => events.flatMap((e) => e.type === 'Overtook' ? [`${e.fn}>${e.other}@${e.n}`] : [])

  it('computes each function exactly where it is a whole number', () => {
    expect(growthValue('factorial', 100).exact?.digits).toBe(158)
    expect(growthValue('factorial', 100).exact?.text(200).slice(0, 12)).toBe('933262154439')
    expect(growthValue('exponential', 64).exact?.value).toBe(18446744073709551616n)
    expect(growthValue('quadratic', 100).exact?.value).toBe(10000n)
    expect(growthValue('linearithmic', 8).approx).toBe(24)
    expect(growthValue('linearithmic', 8).exact).toBeUndefined()
    expect(growthValue('factorial', 100).log10).toBeCloseTo(157.97, 2)
  })

  it('reports every overtaking as it happens, ties included: 2ⁿ passes n² at 5 after n² passed it at 3', () => {
    const events = run(growthRace(10)).flat()
    expect(overtakes(events).sort()).toEqual([
      'exponential>quadratic@5',
      'factorial>exponential@4',
      'factorial>linear@3',
      'factorial>linearithmic@3',
      'factorial>quadratic@4',
      'linearithmic>linear@3',
      'quadratic>exponential@3',
    ].sort())
  })

  it('compares exactly where both values are whole numbers, and by size beyond doubles', () => {
    expect(compareGrowth(growthValue('quadratic', 4), growthValue('exponential', 4))).toBe(0)
    expect(compareGrowth(growthValue('linearithmic', 2), growthValue('linear', 2))).toBe(0)
    expect(compareGrowth(growthValue('factorial', 100), growthValue('linearithmic', 100))).toBe(1)
  })

  it('advances every function each step from n = 2, and repeats exactly after a reset', () => {
    const race = growthRace(30)
    expect(race.length).toBe(29)
    const first = run(race)
    expect(first[0].filter((e) => e.type === 'Advanced').map((e) => e.n)).toEqual([2, 2, 2, 2, 2])
    expect(race.state().n).toBe(30)
    race.reset()
    expect(race.state().n).toBe(1)
    expect(run(race)).toEqual(first)
    expect(() => growthRace(101)).toThrow(RangeError)
    expect(() => growthRace(2)).toThrow(RangeError)
  })
})
