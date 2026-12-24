import { BAND_POSITIONS, Health, Outcome, Provenance, Salience } from '../../../contract'
import { HEALTH_LOOK, HEALTH_ORDER } from '../Semantics'
import { ColourRole, identityRole, identitySlotOf } from './roles'

// Where a cue appears on a carrier, and which perceptual dimension of it carries the meaning.
export type Channel = 'core' | 'ring' | 'size' | 'halo' | 'label' | 'pulse' | 'band' | 'sound' | 'log'

export type Dimension = 'hue' | 'style' | 'lightness' | 'size' | 'shape' | 'priority' | 'duration' | 'fill' | 'harmony' | 'contour' | 'motif'

export interface Cue {
  channel: Channel
  dimension: Dimension
  // A colour role, or the carrier's own identity hue.
  role?: ColourRole | 'identity'
  detail?: string
}

export interface GrammarRow {
  meaning: string
  label: string
  // None: the meaning is the normal one, and draws no cue (Principle 6).
  cues: Cue[]
}

const ring = (health: Health): Cue[] => {
  const look = HEALTH_LOOK[health]
  if (!look.role || !look.ring) { return health === 'inactive' ? [{ channel: 'core', dimension: 'lightness', detail: 'dimmed' }] : [] }
  return [
    { channel: 'ring', dimension: 'hue', role: look.role },
    { channel: 'ring', dimension: 'style', detail: `${look.ring} ring` },
    ...(health === 'critical' || health === 'warning' ? [{ channel: 'label' as const, dimension: 'priority' as const, detail: 'keeps its label' }] : []),
  ]
}

const OUTCOME_CUES: Record<Outcome, Cue[]> = {
  ok: [],
  warning: [{ channel: 'pulse', dimension: 'hue', role: 'semantic.warning' }, { channel: 'sound', dimension: 'harmony', detail: 'an open interval' }],
  error: [{ channel: 'pulse', dimension: 'hue', role: 'semantic.error' }, { channel: 'pulse', dimension: 'shape', detail: 'diamond' }, { channel: 'sound', dimension: 'harmony', detail: 'a dissonant, rough interval' }],
}

const OUTCOME_LABELS: Record<Outcome, string> = { ok: 'OK', warning: 'Warning', error: 'Error' }

// Routine is the normal and draws no cue; each tier above is larger and lasts longer than every one below.
const SALIENCE_CUES: Record<Salience, Cue[]> = {
  routine: [],
  notable: [{ channel: 'pulse', dimension: 'size', detail: 'larger' }, { channel: 'pulse', dimension: 'duration', detail: 'lasts longer' }, { channel: 'sound', dimension: 'motif', detail: 'two notes' }],
  major: [{ channel: 'pulse', dimension: 'size', detail: 'largest' }, { channel: 'pulse', dimension: 'duration', detail: 'lasts longest' }, { channel: 'sound', dimension: 'motif', detail: 'three notes, repeating until acknowledged' }],
}

const SALIENCE_LABELS: Record<Salience, string> = { routine: 'Routine', notable: 'Notable', major: 'Major' }

/**
 * GRAMMAR
 *
 * @description The one mapping from meaning to expression, the same for every source and theme: each meaning's cues,
 *              by channel, dimension and colour role. Data, so the legend is generated from it and tests can check
 *              every row against the rules in laws.test.ts.
 */

export const GRAMMAR: ReadonlyArray<GrammarRow> = [
  { meaning: 'identity', label: 'Type', cues: [{ channel: 'core', dimension: 'hue', role: 'identity' }] },
  ...HEALTH_ORDER.map((health): GrammarRow => ({ meaning: `health.${health}`, label: HEALTH_LOOK[health].label, cues: ring(health) })),
  ...(['ok', 'warning', 'error'] as const).map((outcome): GrammarRow => ({ meaning: `outcome.${outcome}`, label: OUTCOME_LABELS[outcome], cues: OUTCOME_CUES[outcome] })),
  ...(['routine', 'notable', 'major'] as const).map((salience): GrammarRow => ({ meaning: `salience.${salience}`, label: SALIENCE_LABELS[salience], cues: SALIENCE_CUES[salience] })),
  { meaning: 'direction.onset', label: 'Onset', cues: [{ channel: 'sound', dimension: 'contour', detail: 'falling' }, { channel: 'log', dimension: 'shape', detail: '↓ in the event log, linked to its recovery' }] },
  { meaning: 'direction.recovery', label: 'Recovery', cues: [{ channel: 'sound', dimension: 'contour', detail: 'rising' }, { channel: 'log', dimension: 'shape', detail: '↑ in the event log, linked to its onset' }] },
  { meaning: 'attributed', label: 'Reported by', cues: [{ channel: 'band', dimension: 'hue', role: 'identity', detail: 'a mark per source, when fewer report it than report its type' }] },
  { meaning: 'disputed', label: 'Disputed', cues: [{ channel: 'band', dimension: 'hue', role: 'semantic.warning', detail: 'the last mark' }] },
  { meaning: 'provisional', label: 'Known only by reference', cues: [{ channel: 'core', dimension: 'fill', detail: 'unfilled' }] },
  { meaning: 'magnitude', label: 'Size', cues: [{ channel: 'size', dimension: 'size', detail: 'larger is more' }, { channel: 'label', dimension: 'priority', detail: 'larger keeps its label' }] },
  { meaning: 'selected', label: 'Selected', cues: [{ channel: 'halo', dimension: 'hue', role: 'focus' }, { channel: 'core', dimension: 'size', detail: '1.3×' }] },
]

export const grammarRow = (meaning: string): GrammarRow | undefined => GRAMMAR.find((row) => row.meaning === meaning)

export const outcomeRole = (outcome: Outcome): ColourRole | undefined => {
  const hue = OUTCOME_CUES[outcome].find((cue) => cue.dimension === 'hue')?.role
  return hue === 'identity' ? undefined : hue
}

/**
 * bandRoles
 *
 * @description What a node's facet band holds, by colour role, position by position: a mark per reporting source in
 *              its identity colour while fewer sources report it than report its type, and the disputed mark always in
 *              the last position. Empty at normal (Principle 6).
 */

export const bandRoles = (facets: ReadonlyArray<{ facet: string }>, provenance: Provenance, slotOf: (source: string) => number = (source) => identitySlotOf(source)): Array<ColourRole | undefined> => {
  const has = (name: string): boolean => facets.some((entry) => entry.facet === name)
  const band: Array<ColourRole | undefined> = new Array(BAND_POSITIONS).fill(undefined)
  if (has('Attributed') && provenance.partial) { provenance.sources.slice(0, BAND_POSITIONS - 1).forEach((source, i) => { band[i] = identityRole(slotOf(source)) }) }
  if (has('Disputed')) { band[BAND_POSITIONS - 1] = 'semantic.warning' }
  return band.some(Boolean) ? band : []
}
