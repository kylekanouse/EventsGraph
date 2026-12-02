import type { TickFormat } from '../../../contract'

export interface Tick {
  value: number
  major: boolean
  text?: string
}

export const TICK_CAP: number = 400

const EPSILON: number = 1e-9

const SUPERSCRIPT: Record<string, string> = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '-': '⁻' }

// Decimal strings, so 3 × 10⁻¹ is 0.3 and not 0.30000000000000004.
const decimal = (mantissa: number, exponent: number): number => Number(`${mantissa}e${exponent}`)

const tidy = (value: number): number => Number(value.toPrecision(12))

/**
 * niceStep
 *
 * @description A step of 1, 2 or 5 times a power of ten that cuts the span into about `count` parts.
 */

export const niceStep = (span: number, count: number = 10): number => {
  const raw = Math.abs(span) / Math.max(1, count)
  if (!Number.isFinite(raw) || raw <= 0) { return 1 }
  const exponent = Math.floor(Math.log10(raw))
  const mantissa = raw / Math.pow(10, exponent)
  const nice = [1, 2, 5, 10].find((m) => m >= mantissa - EPSILON) ?? 10
  return decimal(nice, exponent)
}

const coarser = (step: number): number => {
  const exponent = Math.floor(Math.log10(step) + EPSILON)
  const mantissa = step / Math.pow(10, exponent)
  const next = [2, 5, 10].find((m) => m > mantissa + EPSILON) ?? 10
  return decimal(next, exponent)
}

const multiples = (lo: number, hi: number, step: number): number[] => {
  const out: number[] = []
  for (let k = Math.ceil(lo / step - EPSILON); k * step <= hi + Math.abs(step) * EPSILON; k++) { out.push(tidy(k * step)) }
  return out
}

/**
 * linearTicks
 *
 * @description Ticks at every multiple of `step` inside the domain, with four minor ticks between majors when asked.
 *              More than `cap` drops the minor ticks first, then thins to the next coarser step of 1, 2 or 5.
 */

export const linearTicks = (domain: [number, number], step: number, cap: number = TICK_CAP, minor: boolean = false): Tick[] => {
  const lo = Math.min(...domain), hi = Math.max(...domain)
  if (!(step > 0) || !Number.isFinite(lo) || !Number.isFinite(hi)) { return [] }
  let major = step
  while ((hi - lo) / major + 1 > cap) { major = coarser(major) }
  const majors = multiples(lo, hi, major)
  if (!minor) { return majors.map((value) => ({ value, major: true })) }
  const all = multiples(lo, hi, major / 5)
  if (all.length > cap) { return majors.map((value) => ({ value, major: true })) }
  const isMajor = new Set(majors)
  return all.map((value) => ({ value, major: isMajor.has(value) }))
}

/**
 * decadeTicks
 *
 * @description Ticks at the powers of ten inside a positive domain, and at 2 to 9 times each when `minor` is set.
 *              More than `cap` drops the minor ticks first, then keeps every second, fifth or tenth decade.
 */

export const decadeTicks = (domain: [number, number], minor: boolean = false, cap: number = TICK_CAP): Tick[] => {
  const lo = Math.min(...domain), hi = Math.max(...domain)
  if (!(lo > 0) || !Number.isFinite(hi)) { return [] }
  const first = Math.floor(Math.log10(lo) + EPSILON), last = Math.ceil(Math.log10(hi) - EPSILON)
  const inside = (value: number): boolean => value >= lo * (1 - EPSILON) && value <= hi * (1 + EPSILON)
  let every = 1
  while ((last - first) / every + 1 > cap) { every = coarser(every) }
  const exponents: number[] = []
  for (let e = Math.ceil(first / every) * every; e <= last; e += every) { exponents.push(e) }
  const majors = exponents.map((e) => decimal(1, e)).filter(inside).map((value) => ({ value, major: true }))
  if (!minor || every > 1) { return majors }
  const all: Tick[] = []
  for (let e = first; e <= last; e++) {
    for (let m = 1; m <= 9; m++) {
      const value = decimal(m, e)
      if (inside(value)) { all.push({ value, major: m === 1 }) }
    }
  }
  return all.length > cap ? majors : all
}

const superscript = (exponent: number): string => String(exponent).split('').map((c) => SUPERSCRIPT[c] ?? c).join('')

/**
 * powerText
 *
 * @description Ten to a power, written with a superscript when the power is a whole number: 10³, 10⁻², 10^2.5.
 */

export const powerText = (exponent: number): string => Number.isInteger(exponent) ? `10${superscript(exponent)}` : `10^${tidy(exponent)}`

const plainText = (value: number): string => value.toLocaleString('en-GB', { maximumFractionDigits: 6 })

const scientific = (value: number): string => {
  if (value === 0) { return '0' }
  const exponent = Math.floor(Math.log10(Math.abs(value)) + EPSILON)
  const mantissa = Number((value / Math.pow(10, exponent)).toPrecision(3))
  return mantissa === 1 ? powerText(exponent) : mantissa === -1 ? `−${powerText(exponent)}` : `${plainText(mantissa)} × ${powerText(exponent)}`
}

// The short scale, as English uses it now.
const WORDS: Array<[number, string]> = [[12, 'trillion'], [9, 'billion'], [6, 'million'], [3, 'thousand']]

const wordsText = (value: number): string => {
  const size = Math.abs(value)
  if (size < 1000) { return plainText(value) }
  if (size >= 1e15) { return scientific(value) }
  const [exponent, word] = WORDS.find(([e]) => size >= decimal(1, e) * (1 - EPSILON)) as [number, string]
  return `${plainText(tidy(value / decimal(1, exponent)))} ${word}`
}

/**
 * tickText
 *
 * @description A tick's value as text: `plain` with thousands separated, `words` with thousand, million, billion or
 *              trillion, `power` as a power of ten (2 × 10³). Very large or small plain values are written as powers.
 */

export const tickText = (value: number, format: TickFormat = 'plain'): string => {
  if (format === 'power') { return scientific(value) }
  if (format === 'words') { return wordsText(value) }
  const size = Math.abs(value)
  return size >= 1e21 || (size > 0 && size < 1e-6) ? scientific(value) : plainText(value)
}

/**
 * axisText
 *
 * @description A value on an axis as that axis's ticks write it: on a linear axis of powers, the value is the power.
 */

export const axisText = (value: number, format: TickFormat, log: boolean): string => format === 'power' && !log ? powerText(value) : tickText(value, format)
