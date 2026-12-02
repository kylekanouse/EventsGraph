import { describe, expect, it } from 'vitest'
import { TICK_CAP, decadeTicks, linearTicks, niceStep, powerText, tickText } from '../ticks'

describe('linear ticks', () => {

  it('fall on every multiple of the step inside the domain, all major', () => {
    expect(linearTicks([0, 20000], 5000)).toEqual([0, 5000, 10000, 15000, 20000].map((value) => ({ value, major: true })))
    expect(linearTicks([-1.5, 1.5], 0.5).map((t) => t.value)).toEqual([-1.5, -1, -0.5, 0, 0.5, 1, 1.5])
    expect(linearTicks([0.1, 0.35], 0.1).map((t) => t.value)).toEqual([0.1, 0.2, 0.3])
  })

  it('put four minor ticks between majors when asked', () => {
    const ticks = linearTicks([0, 10], 5, TICK_CAP, true)
    expect(ticks.map((t) => t.value)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
    expect(ticks.filter((t) => t.major).map((t) => t.value)).toEqual([0, 5, 10])
  })

  it('drop minor ticks, then thin to the next coarser step of 1, 2 or 5, to stay within the cap', () => {
    expect(linearTicks([0, 100], 1, 50, true).every((t) => t.major)).toBe(true)
    const thinned = linearTicks([0, 1000], 1, 50)
    expect(thinned.length).toBeLessThanOrEqual(50)
    expect(thinned[1].value - thinned[0].value).toBe(50)
    expect(linearTicks([0, 1e6], 1).length).toBeLessThanOrEqual(TICK_CAP)
  })

  it('give nothing for a step that is not positive', () => {
    expect(linearTicks([0, 10], 0)).toEqual([])
    expect(linearTicks([0, 10], -1)).toEqual([])
  })
})

describe('decade ticks', () => {

  it('fall on the powers of ten inside a positive domain', () => {
    expect(decadeTicks([1, 20000]).map((t) => t.value)).toEqual([1, 10, 100, 1000, 10000])
    expect(decadeTicks([2, 20000]).map((t) => t.value)).toEqual([10, 100, 1000, 10000])
    expect(decadeTicks([0.001, 1]).map((t) => t.value)).toEqual([0.001, 0.01, 0.1, 1])
  })

  it('add 2 to 9 times each power as minor ticks when asked', () => {
    const ticks = decadeTicks([1, 100], true)
    expect(ticks.map((t) => t.value)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100])
    expect(ticks.filter((t) => t.major).map((t) => t.value)).toEqual([1, 10, 100])
  })

  it('keep every second, fifth or tenth decade when there are too many', () => {
    expect(decadeTicks([1, 1e100], true, 50).every((t) => t.major)).toBe(true)
    const thinned = decadeTicks([1, 1e300], false, 50).map((t) => Math.log10(t.value))
    expect(thinned.length).toBeLessThanOrEqual(50)
    expect(thinned.slice(0, 3)).toEqual([0, 10, 20])
  })

  it('give nothing for a domain that reaches zero or below', () => {
    expect(decadeTicks([0, 100])).toEqual([])
    expect(decadeTicks([-10, 100])).toEqual([])
  })
})

describe('tick text', () => {

  it('writes plain numbers with thousands separated, and very large or small ones as powers', () => {
    expect(tickText(20000)).toBe('20,000')
    expect(tickText(0.5)).toBe('0.5')
    expect(tickText(-50)).toBe('-50')
    expect(tickText(1e21)).toBe('10²¹')
  })

  it('writes words for thousands, millions, billions and trillions', () => {
    expect(tickText(100, 'words')).toBe('100')
    expect(tickText(1000, 'words')).toBe('1 thousand')
    expect(tickText(10000, 'words')).toBe('10 thousand')
    expect(tickText(2.5e6, 'words')).toBe('2.5 million')
    expect(tickText(1e9, 'words')).toBe('1 billion')
    expect(tickText(3e12, 'words')).toBe('3 trillion')
    expect(tickText(1e18, 'words')).toBe('10¹⁸')
  })

  it('writes powers of ten with superscripts, and other values with a mantissa', () => {
    expect(tickText(1000, 'power')).toBe('10³')
    expect(tickText(0.01, 'power')).toBe('10⁻²')
    expect(tickText(2000, 'power')).toBe('2 × 10³')
    expect(tickText(0, 'power')).toBe('0')
    expect(powerText(157)).toBe('10¹⁵⁷')
    expect(powerText(2.5)).toBe('10^2.5')
  })

  it('chooses a step of 1, 2 or 5 times a power of ten', () => {
    expect(niceStep(20000)).toBe(2000)
    expect(niceStep(160)).toBe(20)
    expect(niceStep(3)).toBe(0.5)
    expect(niceStep(0)).toBe(1)
  })
})
