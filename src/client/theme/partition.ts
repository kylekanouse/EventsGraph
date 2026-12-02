import type { Theme } from './index'
import { hueDistance, oklch } from './oklch'

export interface HueRange {
  role: string
  centre: number
  halfWidth: number
  minChroma: number
}

// Hue ranges in OKLCH degrees. A role's colour must fall inside its own range, and no other colour role may borrow a
// range. Identity hues, when the theme has them, must fall outside all of them.
export const RESERVED_HUES: ReadonlyArray<HueRange> = [
  { role: 'semantic.error', centre: 27, halfWidth: 25, minChroma: 0.12 },
  { role: 'semantic.warning', centre: 80, halfWidth: 25, minChroma: 0.1 },
  { role: 'semantic.recovery', centre: 146, halfWidth: 28, minChroma: 0.12 },
  { role: 'focus', centre: 328, halfWidth: 18, minChroma: 0.18 },
]

export const NEUTRAL = { role: 'semantic.unknown', maxChroma: 0.04 }

// Identity hues keep this far from every reserved range, sit in the data lightness band, and stay apart from each
// other. Dimming multiplies linear light by a quarter, which must leave every identity below the band.
export const IDENTITY = { prefix: 'identity.', margin: 10, minChroma: 0.08, lightness: [0.6, 0.88] as const, minDistance: 0.08, dimmed: 0.25 }

const lab = (rgb: [number, number, number]): [number, number, number] => {
  const { l, c, h } = oklch(rgb)
  return [l, c * Math.cos(h * Math.PI / 180), c * Math.sin(h * Math.PI / 180)]
}

export const inRange = (range: HueRange, hue: number): boolean => hueDistance(range.centre, hue) <= range.halfWidth

export const rangesOverlap = (a: HueRange, b: HueRange): boolean => hueDistance(a.centre, b.centre) <= a.halfWidth + b.halfWidth

/**
 * partitionProblems
 *
 * @description What in a theme breaks the colour partition: a reserved role outside its range or too grey to read as
 *              its hue, or a neutral role with a hue.
 */

export const partitionProblems = (theme: Theme): string[] => {
  const problems: string[] = []
  RESERVED_HUES.forEach((range) => {
    if (!theme.has(range.role)) { problems.push(`${theme.id}: no ${range.role}`); return }
    const { c, h } = oklch(theme.rgb(range.role))
    if (!inRange(range, h)) { problems.push(`${theme.id}: ${range.role} hue ${h.toFixed(0)}° is outside ${range.centre}° ± ${range.halfWidth}°`) }
    if (c < range.minChroma) { problems.push(`${theme.id}: ${range.role} chroma ${c.toFixed(3)} is below ${range.minChroma}`) }
  })
  const identities = theme.roles.filter((role) => role.startsWith(IDENTITY.prefix))
  identities.forEach((role) => {
    const rgb = theme.rgb(role), { l, c, h } = oklch(rgb)
    RESERVED_HUES.filter((range) => hueDistance(range.centre, h) <= range.halfWidth + IDENTITY.margin)
      .forEach((range) => problems.push(`${theme.id}: ${role} hue ${h.toFixed(0)}° is within ${IDENTITY.margin}° of ${range.role}`))
    if (c < IDENTITY.minChroma) { problems.push(`${theme.id}: ${role} is too grey to read as an identity`) }
    if (l < IDENTITY.lightness[0] || l > IDENTITY.lightness[1]) { problems.push(`${theme.id}: ${role} lightness ${l.toFixed(2)} is outside the data band`) }
    if (oklch(theme.linear(role).map((v) => v * IDENTITY.dimmed).map((v) => v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055) as [number, number, number]).l >= IDENTITY.lightness[0]) {
      problems.push(`${theme.id}: ${role} dimmed stays in the data band`)
    }
  })
  identities.forEach((a, i) => identities.slice(i + 1).forEach((b) => {
    const [p, q] = [lab(theme.rgb(a)), lab(theme.rgb(b))]
    const d = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])
    if (d < IDENTITY.minDistance) { problems.push(`${theme.id}: ${a} and ${b} are ${d.toFixed(3)} apart in OKLab`) }
  }))
  theme.roles.filter((role) => role.startsWith('ground.')).forEach((role) => {
    const { c, h } = oklch(theme.rgb(role))
    if (c <= NEUTRAL.maxChroma) { return }
    RESERVED_HUES.filter((range) => inRange(range, h)).forEach((range) => problems.push(`${theme.id}: ${role} borrows the ${range.role} hue range`))
  })
  if (!theme.has(NEUTRAL.role)) {
    problems.push(`${theme.id}: no ${NEUTRAL.role}`)
  } else if (oklch(theme.rgb(NEUTRAL.role)).c > NEUTRAL.maxChroma) {
    problems.push(`${theme.id}: ${NEUTRAL.role} is not neutral`)
  }
  return problems
}
