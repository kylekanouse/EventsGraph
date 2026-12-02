import type { ActivityContext, Cue, SceneActivity } from '../engine/scene/SceneRenderer'
import { CueForm, cueForm } from '../viewmodel/expression/lexicon'
import type Semantics from '../viewmodel/Semantics'
import type { SoundTheme, Theme, Timbre } from '../theme'

const PRIORITY: Record<CueForm['salience'], number> = { notable: 1, major: 2 }

// A voice slot from 1; past the set's size, types share voices.
export const timbreOf = (sound: SoundTheme, voice: number | 'system'): Timbre =>
  voice === 'system' ? sound.system : sound.voices[(Math.max(1, Math.floor(voice)) - 1) % sound.voices.length]

/**
 * cueOf
 *
 * @description A cue form played by the theme: its notes at the theme's pitch, stepping by the outcome's interval,
 *              falling for an onset and rising for a recovery, or sounding together; louder within its tier's range as
 *              magnitude grows.
 */

export const cueOf = (form: CueForm, sound: SoundTheme, voice: number | 'system', magnitude: number, key: string): Cue => {
  const base = voice === 'system' ? sound.systemPitchHz : sound.pitchHz
  const ratio = 2 ** (sound.semitones[form.harmony] / 12)
  const ms = sound.noteMs[form.salience], step = ms + sound.gapMs
  const pitches = Array.from({ length: form.notes }, (_, i) => base * ratio ** i)
  const notes = form.contour === 'interval'
    ? (form.notes === 2 ? pitches.map((hz) => ({ hz, atMs: 0, ms })) : [pitches[0], pitches[1], pitches[0]].map((hz, i) => ({ hz, atMs: i * step, ms })))
    : (form.contour === 'falling' ? [...pitches].reverse() : pitches).map((hz, i) => ({ hz, atMs: i * step, ms }))
  const [low, high] = sound.gain[form.salience]
  return {
    notes,
    timbre: timbreOf(sound, voice),
    gain: low + (high - low) * Math.min(1, Math.max(0, magnitude)),
    ...(form.rough ? { roughnessHz: sound.roughnessHz } : {}),
    priority: PRIORITY[form.salience],
    key,
    ...(form.repeats ? { repeatMs: sound.repeatMs } : {}),
  }
}

// A routine occurrence's very quiet grain in its type's voice, for the background.
export const grainOf = (sound: SoundTheme, voice: number, key: string): Cue => ({
  notes: [{ hz: sound.grain.pitchHz, atMs: 0, ms: sound.grain.noteMs }],
  timbre: timbreOf(sound, voice),
  gain: sound.grain.gain,
  priority: 0,
  key,
})

/**
 * occurrenceCue
 *
 * @description An activity's cue from what it means: its form from the lexicon, its voice from the type of the node it
 *              happens at. Repeats of one meaning at one place share a key, so they merge, whatever the kind is called.
 */

export const occurrenceCue = (semantics: Semantics, theme: Theme, activity: SceneActivity, context: ActivityContext): Cue => {
  const reading = semantics.occurrenceOf({ kind: activity.kind ?? '', outcome: activity.outcome, magnitude: activity.magnitude, attrs: activity.attrs }, { kind: context.kind, attrs: context.attrs as Record<string, unknown> | undefined })
  const key = `${reading.outcome}.${reading.salience}.${reading.direction ?? ''}@${activity.node ?? `${activity.source}→${activity.target}`}`
  const form = cueForm(reading), voice = semantics.voiceOf(context.kind)
  return form ? cueOf(form, theme.sound, voice, reading.magnitude ?? 0, key) : grainOf(theme.sound, voice, key)
}
