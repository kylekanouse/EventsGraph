import dark from './dark.tokens.json'
import synth from './synth.json'

export type Rgb = [number, number, number]

export interface Timbre {
  name: string
  wave: 'sine' | 'triangle' | 'square' | 'sawtooth'
  // Frequency ratio and gain of each partial.
  partials: Array<[number, number]>
  attackMs: number
  decayMs: number
  filterHz: number
}

// The numbers the sound lexicon is played with. A theme changes how a cue sounds, never which meaning it carries.
export interface SoundTheme {
  voices: Timbre[]
  system: Timbre
  pitchHz: number
  systemPitchHz: number
  semitones: { ok: number, warning: number, error: number }
  roughnessHz: number
  noteMs: { notable: number, major: number }
  gapMs: number
  gain: { notable: [number, number], major: [number, number] }
  repeatMs: number
  grain: { pitchHz: number, noteMs: number, gain: number }
}

export interface Theme {
  readonly id: string
  readonly label: string
  readonly roles: ReadonlyArray<string>
  has(role: string): boolean
  // sRGB components from 0 to 1, as CSS and the token file state them.
  rgb(role: string): Rgb
  // Linear-light components, as a WebGL scene blends colour before it converts to sRGB for the screen.
  linear(role: string): Rgb
  hex(role: string): string
  readonly sound: SoundTheme
}

type Group = Record<string, unknown>

const isObject = (value: unknown): value is Group => typeof value === 'object' && value !== null && !Array.isArray(value)

const toLinear = (c: number): number => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4

const toHex = (rgb: Rgb): string => '#' + rgb.map((c) => Math.round(c * 255).toString(16).padStart(2, '0')).join('')

// Only sRGB colours are read; a theme in another colour space is refused rather than converted approximately.
const colourOf = (value: unknown, path: string, problems: string[]): Rgb | undefined => {
  if (!isObject(value)) { problems.push(`${path}: a colour value is an object`); return undefined }
  const { colorSpace, components } = value
  if (colorSpace !== 'srgb') { problems.push(`${path}: colour space ${String(colorSpace)} is not read; use srgb`); return undefined }
  if (!Array.isArray(components) || components.length !== 3 || !components.every((c) => typeof c === 'number' && c >= 0 && c <= 1)) {
    problems.push(`${path}: srgb components are three numbers from 0 to 1`)
    return undefined
  }
  if (value.hex === undefined) { return components as Rgb }
  // The hex is exact where the components are rounded, so it wins once they agree.
  if (typeof value.hex !== 'string' || !/^#[0-9a-f]{6}$/i.test(value.hex)) { problems.push(`${path}: hex is six-digit CSS hex`); return undefined }
  const n = parseInt(value.hex.slice(1), 16)
  const exact: Rgb = [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
  if (exact.some((c, i) => Math.abs(c - (components[i] as number)) > 0.5 / 255)) { problems.push(`${path}: hex and components disagree`); return undefined }
  return exact
}

const walk = (group: Group, path: string[], inherited: string | undefined, out: Map<string, Rgb>, problems: string[]): void => {
  const type = typeof group.$type === 'string' ? group.$type : inherited
  Object.entries(group).forEach(([name, entry]) => {
    if (name.startsWith('$') || !isObject(entry)) { return }
    const at = [...path, name]
    if (!('$value' in entry)) { walk(entry, at, type, out, problems); return }
    const tokenType = typeof entry.$type === 'string' ? entry.$type : type
    if (tokenType !== 'color') { problems.push(`${at.join('.')}: type ${String(tokenType)} is not read`); return }
    const rgb = colourOf(entry.$value, at.join('.'), problems)
    if (rgb) { out.set(at.join('.'), rgb) }
  })
}

const WAVES = new Set(['sine', 'triangle', 'square', 'sawtooth'])

const positive = (value: unknown): boolean => typeof value === 'number' && Number.isFinite(value) && value > 0

const timbreProblems = (value: unknown, path: string): string[] => {
  if (!isObject(value)) { return [`${path}: a timbre is an object`] }
  const partials = value.partials
  return [
    ...(WAVES.has(String(value.wave)) ? [] : [`${path}: wave is sine, triangle, square or sawtooth`]),
    ...(Array.isArray(partials) && partials.length > 0 && partials.every((p) => Array.isArray(p) && p.length === 2 && positive(p[0]) && positive(p[1])) ? [] : [`${path}: partials are [ratio, gain] pairs`]),
    ...(['attackMs', 'decayMs', 'filterHz'] as const).filter((key) => !positive(value[key])).map((key) => `${path}: ${key} is a positive number`),
  ]
}

// Checks the shape the lexicon needs; the values themselves are for listening tests to judge.
const soundProblems = (sound: unknown): string[] => {
  if (!isObject(sound)) { return ['sound: an object'] }
  const voices = sound.voices
  return [
    ...(Array.isArray(voices) && voices.length > 0 ? voices.flatMap((voice, i) => timbreProblems(voice, `sound.voices.${i}`)) : ['sound.voices: at least one timbre']),
    ...timbreProblems(sound.system, 'sound.system'),
    ...(['pitchHz', 'systemPitchHz', 'roughnessHz', 'gapMs', 'repeatMs'] as const).filter((key) => !positive(sound[key])).map((key) => `sound.${key} is a positive number`),
  ]
}

/**
 * readTheme
 *
 * @description Reads a theme stored in the W3C Design Tokens format (2025.10): each token's dotted path is a role.
 */

export const readTheme = (id: string, label: string, document: unknown, sound: unknown = synth): { theme?: Theme, problems: string[] } => {
  const problems: string[] = []
  if (!isObject(document)) { return { problems: ['a theme is a JSON object'] } }
  const colours = new Map<string, Rgb>()
  walk(document, [], undefined, colours, problems)
  problems.push(...soundProblems(sound))
  if (problems.length) { return { problems } }
  const get = (role: string): Rgb => {
    const rgb = colours.get(role)
    if (!rgb) { throw new Error(`Theme ${id} has no colour for ${role}`) }
    return rgb
  }
  return {
    problems,
    theme: {
      id,
      label,
      roles: [...colours.keys()],
      has: (role: string): boolean => colours.has(role),
      rgb: (role: string): Rgb => [...get(role)] as Rgb,
      linear: (role: string): Rgb => get(role).map(toLinear) as Rgb,
      hex: (role: string): string => toHex(get(role)),
      sound: sound as SoundTheme,
    },
  }
}

const load = (id: string, label: string, document: unknown): Theme => {
  const { theme, problems } = readTheme(id, label, document)
  if (!theme) { throw new Error(`Theme ${id}: ${problems.join('; ')}`) }
  return theme
}

export const DARK: Theme = load('dark', 'Dark', dark)

export const THEMES: ReadonlyArray<Theme> = [DARK]

export const DEFAULT_THEME: Theme = DARK
