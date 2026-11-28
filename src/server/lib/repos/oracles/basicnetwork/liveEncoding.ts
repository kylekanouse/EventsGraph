import { EncodingProfile } from '../../../../../contract'

// The audio files are the ones already in public/assets/audio.
export const liveEncoding: EncodingProfile = {
  nodes: [
    { match: { kind: 'provider' }, color: '#58a6ff', size: 6 },
    { match: { kind: 'publisher' }, color: '#bc8cff', size: 6 },
    {
      match: { kind: 'service' },
      color: { from: 'attrs.status', map: { ok: '#3fb950', degraded: '#d29922', down: '#f85149' }, default: '#8b949e' },
      size: { from: 'attrs.weight', scale: 'sqrt', domain: [1, 10], range: [3, 9] },
      charge: { from: 'attrs.weight', domain: [1, 10], range: [-30, -240] },
    },
  ],
  links: [
    { match: { kind: 'calls' }, color: '#6e7681', distance: 45 },
  ],
  activities: [
    {
      match: { kind: 'request' },
      particle: { color: '#58a6ff', width: 3, speed: { from: 'magnitude', domain: [0, 1], range: [0.006, 0.03] } },
      sound: { url: './assets/audio/ping_pong.mp3', volume: { from: 'magnitude', domain: [0, 1], range: [0.1, 0.5] } },
    },
    {
      match: { kind: 'error' },
      pulse: { color: '#f85149', scale: 1.8, decayMs: 900 },
      sound: { url: './assets/audio/explosion.ogg', volume: 0.3 },
    },
  ],
}
