export interface Exact {
  readonly value: bigint
  // For placement on an axis over exponents; finite for every value this holds.
  readonly log10: number
  readonly digits: number
  // Every digit when they fit in maxChars, else the leading digits and the power: 9.33… × 10^157 (158 digits).
  text(maxChars?: number): string
}

// A double holds 15 significant digits exactly, so longer values are read from their leading digits.
const LEADING: number = 15

/**
 * exact
 *
 * @description A positive whole number held exactly, beyond what a double can, with its size as a power of ten.
 */

export const exact = (value: bigint): Exact => {
  if (value < 1n) { throw new RangeError('an exact value is a whole number of at least 1') }
  const digitsText = value.toString()
  const digits = digitsText.length
  const log10 = digits <= LEADING ? Math.log10(Number(value)) : Math.log10(Number(`${digitsText[0]}.${digitsText.slice(1, LEADING)}`)) + digits - 1
  return {
    value, log10, digits,
    text: (maxChars = 40) => digits <= maxChars ? digitsText : `${digitsText[0]}.${digitsText.slice(1, 3)}… × 10^${digits - 1} (${digits} digits)`,
  }
}
