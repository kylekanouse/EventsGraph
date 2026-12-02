import type { Direction, Outcome, Salience } from '../../../contract'

// How a cue's notes move: an onset falls, its recovery rises, so the answer is heard as an answer; an occurrence with no
// direction sounds its interval.
export type Contour = 'falling' | 'rising' | 'interval'

export interface CueForm {
  salience: Exclude<Salience, 'routine'>
  // Two notes for notable, three for major.
  notes: 2 | 3
  // Harmony carries outcome: consonant for ok, open for warning, dissonant for error.
  harmony: Outcome
  contour: Contour
  // Amplitude roughness, for error.
  rough: boolean
  // Major cues repeat until acknowledged.
  repeats: boolean
}

export interface Occurrence {
  outcome: Outcome
  salience: Salience
  direction?: Direction
}

/**
 * cueForm
 *
 * @description The sound lexicon (sound §5): an occurrence's meaning as the form of its cue, the same for every source
 *              and voice. A routine occurrence has no cue of its own; it feeds the background. Voices carry identity
 *              and are chosen elsewhere; the form carries meaning.
 */

export const cueForm = (occurrence: Occurrence): CueForm | undefined => {
  if (occurrence.salience === 'routine') { return undefined }
  return {
    salience: occurrence.salience,
    notes: occurrence.salience === 'major' ? 3 : 2,
    harmony: occurrence.outcome,
    contour: occurrence.direction === 'onset' ? 'falling' : occurrence.direction === 'recovery' ? 'rising' : 'interval',
    rough: occurrence.outcome === 'error',
    repeats: occurrence.salience === 'major',
  }
}

const HARMONY: Record<Outcome, string> = { ok: 'consonant', warning: 'open', error: 'dissonant, rough' }

const CONTOUR: Record<Contour, string> = { falling: 'falling', rising: 'rising', interval: 'together' }

// How the legend describes a form.
export const describeForm = (form: CueForm): string =>
  `${form.notes === 3 ? 'three notes' : 'two notes'}, ${HARMONY[form.harmony]}, ${CONTOUR[form.contour]}${form.repeats ? ', repeats until acknowledged' : ''}`

// Events Graph's own cues, in the reserved system voice and without position (sound §5.3).
export const SYSTEM_CUES = {
  firstSnapshot: { outcome: 'ok', salience: 'notable', direction: 'recovery' },
  disconnected: { outcome: 'warning', salience: 'notable', direction: 'onset' },
  reconnected: { outcome: 'ok', salience: 'notable', direction: 'recovery' },
  rejected: { outcome: 'error', salience: 'notable', direction: 'onset' },
  actionDone: { outcome: 'ok', salience: 'notable' },
  actionFailed: { outcome: 'error', salience: 'notable' },
} as const satisfies Record<string, Occurrence>

export type SystemCue = keyof typeof SYSTEM_CUES
