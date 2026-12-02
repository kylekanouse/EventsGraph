import type { AudioSettings, Cue } from '../scene/SceneRenderer'

export type Position = [number, number, number]

export interface Playing {
  stop(): void
}

// Where cues are heard. The scheduler decides what plays; the sink makes the sound.
export interface CueSink {
  play(cue: Cue, at: Position | undefined, gain: number): Playing
  // The continuous background: 0 stops it.
  bed(level: number, at: Position | undefined, gain: number): void
}

// Provisional until listening tests (sound §10 item 2).
export const SCHEDULE = {
  // Cues sounding at once; grains have their own allowance.
  voices: 8,
  // Starts closer than this within one priority are skipped.
  minIntervalMs: 30,
  // A cue with the same key started this recently merges into it.
  mergeMs: 250,
  // This many notable cues within the window is a flood: later ones raise the background instead of sounding.
  flood: { count: 5, windowMs: 2000 },
  // Routine occurrences per second over the window, above which grains give way to the bed.
  bedRate: 8,
  grainsPerSecond: 4,
  rateWindowMs: 2000,
  // The background's gain while a major cue sounds.
  duck: 0.3,
}

export type Offered = 'played' | 'merged' | 'flooded' | 'thinned' | 'floored' | 'stolen-none' | 'muted'

interface Active {
  cue: Cue
  playing: Playing
  started: number
  ends: number
}

const lengthOf = (cue: Cue): number => Math.max(...cue.notes.map((note) => note.atMs + note.ms)) + cue.timbre.decayMs

/**
 * CueScheduler
 *
 * @description What of a stream of cues is heard (sound §6): a major cue always gets a voice, taking the lowest
 *              priority, oldest one; a notable cue never takes a major's. Repeats of one key close together merge,
 *              starts within one priority keep a minimum interval, and a flood of notable cues is summarised into the
 *              background. Routine grains are thinned evenly to a few a second, and above a rate give way to a bed
 *              whose level follows the rate; the background ducks while a major cue sounds.
 */

export default class CueScheduler {

  private _sink: CueSink

  private _settings: AudioSettings = { gain: 1, minPriority: 1, background: true }

  private _active: Active[] = []

  private _lastStart: Map<number, number> = new Map()

  private _lastKey: Map<string, number> = new Map()

  private _notable: number[] = []

  private _routine: number[] = []

  private _routineAt: Position | undefined

  private _credit: number = 0

  private _stats: Record<Offered, number> = { played: 0, merged: 0, flooded: 0, thinned: 0, floored: 0, 'stolen-none': 0, muted: 0 }

  constructor(sink: CueSink) {
    this._sink = sink
  }

  get stats(): Readonly<Record<Offered, number>> { return { ...this._stats } }

  get settings(): AudioSettings { return { ...this._settings } }

  set(settings: AudioSettings, now: number): void {
    this._settings = { ...settings }
    if (settings.gain <= 0) { this._active.forEach((active) => active.playing.stop()); this._active = [] }
    this._updateBed(now)
  }

  private _count(result: Offered): Offered {
    this._stats[result]++
    return result
  }

  private _window(list: number[], now: number, ms: number): number[] {
    while (list.length && now - list[0] > ms) { list.shift() }
    return list
  }

  private _routineRate(now: number): number { return this._window(this._routine, now, SCHEDULE.rateWindowMs).length / (SCHEDULE.rateWindowMs / 1000) }

  private _majorSounding(now: number): boolean { return this._active.some((active) => active.cue.priority >= 2 && active.ends > now) }

  private _backgroundGain(now: number): number { return this._settings.gain * (this._majorSounding(now) ? SCHEDULE.duck : 1) }

  private _updateBed(now: number): void {
    const rate = this._routineRate(now)
    const on = this._settings.background && this._settings.gain > 0 && rate > SCHEDULE.bedRate
    this._sink.bed(on ? Math.min(1, Math.log2(rate / SCHEDULE.bedRate) / 3 + 0.25) : 0, this._routineAt, this._backgroundGain(now))
  }

  // A grain: counted towards the background's rate, and heard only while the rate is low, evenly thinned.
  private _grain(cue: Cue, at: Position | undefined, now: number): Offered {
    this._routine.push(now)
    this._routineAt = at
    const rate = this._routineRate(now)
    this._updateBed(now)
    if (!this._settings.background) { return this._count('floored') }
    if (rate > SCHEDULE.bedRate) { return this._count('thinned') }
    this._credit += Math.min(1, SCHEDULE.grainsPerSecond / Math.max(rate, 1e-9))
    if (this._credit < 1) { return this._count('thinned') }
    this._credit -= 1
    this._sink.play(cue, at, this._backgroundGain(now))
    return this._count('played')
  }

  offer(cue: Cue, at: Position | undefined, now: number): Offered {
    if (this._settings.gain <= 0) { return this._count('muted') }
    if (cue.priority <= 0) { return this._grain(cue, at, now) }
    if (cue.priority < this._settings.minPriority) { return this._count('floored') }

    this._active = this._active.filter((active) => active.ends > now)

    const last = this._lastKey.get(cue.key)
    if (last !== undefined && now - last < SCHEDULE.mergeMs) { return this._count('merged') }
    const lastStart = this._lastStart.get(cue.priority)
    if (lastStart !== undefined && now - lastStart < SCHEDULE.minIntervalMs) { return this._count('thinned') }

    if (cue.priority === 1) {
      const recent = this._window(this._notable, now, SCHEDULE.flood.windowMs)
      recent.push(now)
      if (recent.length > SCHEDULE.flood.count) {
        this._routine.push(now)
        this._updateBed(now)
        return this._count('flooded')
      }
    }

    if (this._active.length >= SCHEDULE.voices) {
      const candidates = this._active.filter((active) => active.cue.priority <= cue.priority)
      if (!candidates.length) { return this._count('stolen-none') }
      const victim = candidates.reduce((worst, next) => next.cue.priority < worst.cue.priority || (next.cue.priority === worst.cue.priority && next.started < worst.started) ? next : worst)
      victim.playing.stop()
      this._active = this._active.filter((active) => active !== victim)
    }

    const playing = this._sink.play(cue, at, this._settings.gain)
    this._active.push({ cue, playing, started: now, ends: now + lengthOf(cue) })
    this._lastKey.set(cue.key, now)
    this._lastStart.set(cue.priority, now)
    if (this._lastKey.size > 512) { [...this._lastKey].filter(([, at]) => now - at > SCHEDULE.mergeMs).forEach(([key]) => this._lastKey.delete(key)) }
    if (cue.priority >= 2) { this._updateBed(now) }
    return this._count('played')
  }

  // Plays a cue outside the stream: a repeat, a system cue or an example. Only mute stops it.
  preview(cue: Cue, at?: Position): void {
    if (this._settings.gain > 0) { this._sink.play(cue, at, this._settings.gain) }
  }

  // Lets the bed follow the rate as time passes with nothing arriving.
  tick(now: number): void { this._updateBed(now) }

  dispose(): void {
    this._active.forEach((active) => active.playing.stop())
    this._active = []
    this._sink.bed(0, undefined, 0)
  }
}
