import type { AudioSettings, AudioState } from '../engine/scene/SceneRenderer'
import { Store, createStore } from './store'

// What the viewer chose, remembered per viewer (sound §7).
export interface AudioPreferences {
  muted: boolean
  // 0 to 1.
  volume: number
  // Only major cues: the salience floor.
  majorOnly: boolean
  background: boolean
}

export interface AudioControlsState extends AudioPreferences {
  // Whether the browser lets audio play yet: it waits for a gesture.
  running: AudioState
}

export const DEFAULT_AUDIO: AudioPreferences = { muted: false, volume: 0.8, majorOnly: false, background: true }

// Priorities as the encoding gives them: background grains 0, notable 1, major 2.
const NOTABLE: number = 1, MAJOR: number = 2

export const audioSettings = (preferences: AudioPreferences): AudioSettings => ({
  gain: preferences.muted ? 0 : Math.min(1, Math.max(0, preferences.volume)),
  minPriority: preferences.majorOnly ? MAJOR : NOTABLE,
  background: preferences.background && !preferences.majorOnly,
})

/**
 * AudioControls
 *
 * @description The viewer's sound controls: mute, volume, major cues only, and the background on or off. WCAG 2
 *              success criterion 1.4.2 asks for a way to stop or quieten sound that plays by itself, and a stream of
 *              cues is close enough to that case that the controls are always offered. Every change goes to `apply`
 *              and to `remember`.
 */

export default class AudioControls {

  readonly store: Store<AudioControlsState>

  private _apply: (settings: AudioSettings) => void

  private _remember: (preferences: AudioPreferences) => void

  constructor(initial: Partial<AudioPreferences>, apply: (settings: AudioSettings) => void, remember: (preferences: AudioPreferences) => void = () => {}) {
    this._apply = apply
    this._remember = remember
    this.store = createStore<AudioControlsState>({ ...DEFAULT_AUDIO, ...initial, running: 'unavailable' })
    this._apply(audioSettings(this.store.get()))
  }

  get state(): AudioControlsState { return this.store.get() }

  // Whether repeating major cues may sound now. Mute stops them; the floor's highest setting still lets major cues through.
  get canRepeat(): boolean { return !this.state.muted && this.state.volume > 0 }

  private _change(change: Partial<AudioPreferences>): void {
    const next = { ...this.store.get(), ...change }
    this.store.set(next)
    const preferences: AudioPreferences = { muted: next.muted, volume: next.volume, majorOnly: next.majorOnly, background: next.background }
    this._apply(audioSettings(preferences))
    this._remember(preferences)
  }

  setMuted(muted: boolean): void { this._change({ muted }) }

  setVolume(volume: number): void { this._change({ volume: Math.min(1, Math.max(0, volume)), ...(volume > 0 ? { muted: false } : {}) }) }

  setMajorOnly(majorOnly: boolean): void { this._change({ majorOnly }) }

  setBackground(background: boolean): void { this._change({ background }) }

  running(state: AudioState): void {
    if (state !== this.store.get().running) { this.store.set({ ...this.store.get(), running: state }) }
  }
}
