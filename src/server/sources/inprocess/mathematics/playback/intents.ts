import { ActionResult, Intent } from '../../../../../contract'
import { Subscriber } from '../../../OracleAdapter'
import { ContextDefinition } from '../../defineOracle'
import { Players, SPEEDS, Speed } from './Player'

const playback = (intent: string, label: string, description: string): Intent => ({ intent, label, description, target: 'scene', effect: 'read', result: 'message' })

// Scene reads: each moves only the asking viewer's own run, as Quakes nearby adds only to the asking viewer's scene.
export const PLAYBACK_INTENTS: Intent[] = [
  playback('play', 'Play', 'Play your own run of this process from where it is'),
  playback('pause', 'Pause', 'Pause your own run where it is'),
  playback('step', 'Step', 'Pause, then take one step'),
  playback('back', 'Back', 'Pause, then go back one step by replaying the run from its start'),
  playback('restart', 'Restart', 'Go back to the start and play'),
  {
    ...playback('speed', 'Speed', 'How many steps a second your run plays at'),
    params: { type: 'object', properties: { speed: { type: 'integer', title: 'Steps a second', enum: [...SPEEDS] } }, required: ['speed'] },
  },
]

const notOpen = (): never => { throw new Error('Open this context in this feed first.') }

const command = (players: Players, intent: string, params: Record<string, unknown>, subscriber: Subscriber | undefined): string => {
  const player = players.get(subscriber) ?? notOpen()
  switch (intent) {
    case 'play': return player.play()
    case 'pause': return player.pause()
    case 'step': return player.step()
    case 'back': return player.back()
    case 'restart': return player.restart()
    default: return player.setSpeed(params.speed as Speed)
  }
}

/**
 * playbackIntents
 *
 * @description The playback intents with the code that answers each, for a context whose viewers each have a player.
 */

export const playbackIntents = (players: Players): NonNullable<ContextDefinition['intents']> => PLAYBACK_INTENTS.map((intent) => ({
  intent,
  run: async (_target, params, subscriber): Promise<ActionResult> => ({ type: 'message', text: command(players, intent.intent, params, subscriber) }),
}))
