import { ContextDefinition } from '../../defineOracle'
import { ModularMapEvent, ModularMapState, modularMap } from '../domain/modularMap'
import { PlaybackDeps, Player, Players, Speed } from '../playback/Player'
import { playbackIntents } from '../playback/intents'
import { timesTablesProjector } from './adapter/project'
import { CONTEXT_ID, LABEL, MULTIPLIER, fields, kinds, params, views } from './manifest'

const notOpen = (): never => { throw new Error('Open this context in this feed first.') }

/**
 * timesTables
 *
 * @description Times tables on a circle: residues mod n, each joined to m times itself, drawn chord by chord in each
 *              viewer's own run.
 */

export const timesTables = (players: Players, deps: PlaybackDeps): ContextDefinition => ({
  id: CONTEXT_ID,
  label: LABEL,
  streamable: true,
  params,
  fields,
  kinds,
  views,
  intents: [
    ...playbackIntents(players),
    {
      intent: MULTIPLIER,
      run: async (_target, values, subscriber) => {
        const player = (players.get(subscriber) ?? notOpen()) as Player<ModularMapEvent, ModularMapState>
        const n = player.current.n, m = values.m as number
        if (m >= n) { throw new Error(`The multiplier must be below n: ${m} is not below ${n}.`) }
        return { type: 'message', text: `Drawing k → ${m}k mod ${n}. ${player.replace(modularMap(n, m))}` }
      },
    },
  ],
  open: (values, sink, subscriber) => {
    const n = values.n as number, m = values.m as number
    if (m >= n) { throw new Error(`The multiplier must be below n: ${m} is not below ${n}.`) }
    return players.open(subscriber, new Player(modularMap(n, m), timesTablesProjector(), sink, deps, values.speed as Speed, `${CONTEXT_ID} n=${n} m=${m}`))
  },
})
