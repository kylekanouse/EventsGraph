import { AudioListener, AudioLoader, Object3D, PositionalAudio } from 'three'

export const VOICES: number = 16

const REF_DISTANCE: number = 300,
      VOLUME: number = 1,
      // Activities can arrive far faster than sounds can be told apart; starts closer together than this are skipped.
      MIN_START_INTERVAL_MS: number = 30

type Voice = { anchor: Object3D, audio: PositionalAudio, startedAt: number }

export interface VoicePoolStats {
  started: number
  skipped: number
}

/**
 * VoicePool
 *
 * @description A fixed set of positional voices with one decoded buffer per sound URL. A new sound takes a free
 *              voice, or the one that started longest ago.
 */

export default class VoicePool {

  private _parent         : Object3D

  private _getListener    : () => AudioListener | undefined

  private _size           : number

  private _voices         : Voice[]                                 = []

  private _buffers        : Map<string, AudioBuffer | 'loading' | 'failed'> = new Map()

  private _loader         : AudioLoader | undefined

  private _lastStartAt    : number                                  = -Infinity

  private _stats          : VoicePoolStats                          = { started: 0, skipped: 0 }

  constructor(parent: Object3D, getListener: () => AudioListener | undefined, size: number = VOICES) {
    this._parent      = parent
    this._getListener = getListener
    this._size        = size
  }

  get stats(): VoicePoolStats { return { ...this._stats } }

  private _buffer(url: string): AudioBuffer | undefined {

    const entry = this._buffers.get(url)
    if (typeof entry === 'object') { return entry }
    if (entry) { return undefined }

    this._buffers.set(url, 'loading')
    this._loader = this._loader || new AudioLoader()
    this._loader.load(
      url,
      (buffer: AudioBuffer): void => { this._buffers.set(url, buffer) },
      undefined,
      (): void => { this._buffers.set(url, 'failed') },
    )

    return undefined
  }

  private _voice(listener: AudioListener, nowMs: number): Voice {

    const free = this._voices.find((voice: Voice) => !voice.audio.isPlaying)
    if (free) { return free }

    if (this._voices.length < this._size) {
      const anchor = new Object3D(),
            audio = new PositionalAudio(listener)
      audio.setRefDistance(REF_DISTANCE)
      audio.setVolume(VOLUME)
      audio.setLoop(false)
      anchor.add(audio)
      this._parent.add(anchor)
      const voice = { anchor, audio, startedAt: nowMs }
      this._voices.push(voice)
      return voice
    }

    return this._voices.reduce((oldest: Voice, voice: Voice) => (voice.startedAt < oldest.startedAt) ? voice : oldest)
  }

  play(url: string, x: number, y: number, z: number, nowMs: number, volume: number = VOLUME): boolean {

    const listener = this._getListener()
    const buffer = listener ? this._buffer(url) : undefined

    if (!listener || !buffer || nowMs - this._lastStartAt < MIN_START_INTERVAL_MS) {
      this._stats.skipped++
      return false
    }

    const voice = this._voice(listener, nowMs)
    if (voice.audio.isPlaying) { voice.audio.stop() }
    if (voice.audio.buffer !== buffer) { voice.audio.setBuffer(buffer) }

    voice.anchor.position.set(x, y, z)
    voice.audio.setVolume(volume)
    voice.startedAt = nowMs
    voice.audio.play()

    this._lastStartAt = nowMs
    this._stats.started++

    return true
  }

  dispose(): void {
    this._voices.forEach((voice: Voice): void => {
      if (voice.audio.isPlaying) { voice.audio.stop() }
      voice.audio.disconnect()
      voice.anchor.removeFromParent()
    })
    this._voices = []
  }
}
