import type { Cue } from '../scene/SceneRenderer'
import type { CueSink, Playing, Position } from './CueScheduler'

// Where a cue's position stops getting louder as the listener approaches it, in scene units.
const REF_DISTANCE: number = 300

const ROUGHNESS_DEPTH: number = 0.5

const NOISE_SECONDS: number = 2

const BED_FILTER_HZ: number = 900

const BED_GAIN: number = 0.08

const SILENCE: Playing = { stop: () => {} }

/**
 * Synth
 *
 * @description Plays cues with Web Audio: each note is its timbre's partials through a low-pass filter under an
 *              attack-decay envelope, with amplitude roughness where the cue asks for it, from a panner at the cue's
 *              position or straight to the listener. The bed is filtered noise from the panner where routine activity
 *              is. Nothing here knows what a cue means.
 */

export default class Synth implements CueSink {

  private _context: BaseAudioContext

  private _out: AudioNode

  private _bed: { source: AudioBufferSourceNode, gain: GainNode, panner: PannerNode } | undefined

  constructor(context: BaseAudioContext, out: AudioNode) {
    this._context = context
    this._out = out
  }

  private _panner(at: Position): PannerNode {
    const panner = this._context.createPanner()
    panner.panningModel = 'HRTF'
    panner.distanceModel = 'inverse'
    panner.refDistance = REF_DISTANCE
    panner.positionX.value = at[0]
    panner.positionY.value = at[1]
    panner.positionZ.value = at[2]
    panner.connect(this._out)
    return panner
  }

  play(cue: Cue, at: Position | undefined, gain: number): Playing {
    const context = this._context
    if (context.state === 'closed' || gain <= 0) { return SILENCE }
    const start = context.currentTime
    const end = start + Math.max(...cue.notes.map((note) => note.atMs + note.ms)) / 1000 + cue.timbre.decayMs / 1000
    const destination = at ? this._panner(at) : this._out
    const master = context.createGain()
    master.gain.value = cue.gain * gain
    const filter = context.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = cue.timbre.filterHz
    filter.connect(master)
    let input: AudioNode = filter
    const sources: Array<OscillatorNode> = []
    if (cue.roughnessHz) {
      const rough = context.createGain()
      rough.gain.value = 1 - ROUGHNESS_DEPTH
      const lfo = context.createOscillator(), depth = context.createGain()
      lfo.frequency.value = cue.roughnessHz
      depth.gain.value = ROUGHNESS_DEPTH
      lfo.connect(depth).connect(rough.gain)
      lfo.start(start)
      lfo.stop(end)
      sources.push(lfo)
      rough.connect(filter)
      input = rough
    }
    master.connect(destination)
    const total = cue.timbre.partials.reduce((sum, [, level]) => sum + level, 0) || 1
    cue.notes.forEach((note) => {
      const on = start + note.atMs / 1000, attack = cue.timbre.attackMs / 1000, off = on + note.ms / 1000 + cue.timbre.decayMs / 1000
      const envelope = context.createGain()
      envelope.gain.setValueAtTime(0, on)
      envelope.gain.linearRampToValueAtTime(1, on + attack)
      envelope.gain.exponentialRampToValueAtTime(0.001, off)
      envelope.connect(input)
      cue.timbre.partials.forEach(([ratio, level]) => {
        const oscillator = context.createOscillator(), partial = context.createGain()
        oscillator.type = cue.timbre.wave
        oscillator.frequency.value = note.hz * ratio
        partial.gain.value = level / total
        oscillator.connect(partial).connect(envelope)
        oscillator.start(on)
        oscillator.stop(off)
        sources.push(oscillator)
      })
    })
    let stopped = false
    const release = (): void => {
      if (stopped) { return }
      stopped = true
      master.disconnect()
      if (destination !== this._out) { destination.disconnect() }
    }
    const last = sources[sources.length - 1]
    if (last) { last.onended = release }
    return {
      stop: (): void => {
        sources.forEach((source) => { try { source.stop() } catch { /* already stopped */ } })
        release()
      },
    }
  }

  bed(level: number, at: Position | undefined, gain: number): void {
    if (level <= 0 || gain <= 0) {
      if (this._bed) { this._bed.gain.gain.setTargetAtTime(0, this._context.currentTime, 0.3) }
      return
    }
    if (!this._bed) {
      const context = this._context
      const buffer = context.createBuffer(1, Math.floor(context.sampleRate * NOISE_SECONDS), context.sampleRate)
      const data = buffer.getChannelData(0)
      for (let i = 0; i < data.length; i++) { data[i] = Math.random() * 2 - 1 }
      const source = context.createBufferSource()
      source.buffer = buffer
      source.loop = true
      const filter = context.createBiquadFilter()
      filter.type = 'lowpass'
      filter.frequency.value = BED_FILTER_HZ
      const bedGain = context.createGain()
      bedGain.gain.value = 0
      const panner = this._panner(at ?? [0, 0, 0])
      source.connect(filter).connect(bedGain).connect(panner)
      source.start()
      this._bed = { source, gain: bedGain, panner }
    }
    if (at) {
      this._bed.panner.positionX.value = at[0]
      this._bed.panner.positionY.value = at[1]
      this._bed.panner.positionZ.value = at[2]
    }
    this._bed.gain.gain.setTargetAtTime(BED_GAIN * level * gain, this._context.currentTime, 0.3)
  }

  dispose(): void {
    if (!this._bed) { return }
    try { this._bed.source.stop() } catch { /* already stopped */ }
    this._bed.panner.disconnect()
    this._bed = undefined
  }
}
