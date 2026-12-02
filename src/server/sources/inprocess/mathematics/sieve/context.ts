import { Node } from '../../../../../contract'
import { ContextDefinition } from '../../defineOracle'
import { factor } from '../../numbercloud/adapter/details'
import { FACTOR } from '../../numbercloud/manifest'
import { sieve } from '../domain/sieve'
import { PlaybackDeps, Player, Players, Speed } from '../playback/Player'
import { playbackIntents } from '../playback/intents'
import { sieveProjector } from './adapter/project'
import { CONTEXT_ID, LABEL, fields, kinds, params, views } from './manifest'

/**
 * sieveContext
 *
 * @description The sieve of Eratosthenes over 2..N in each viewer's own run, small enough to follow step by step.
 */

export const sieveContext = (players: Players, deps: PlaybackDeps): ContextDefinition => ({
  id: CONTEXT_ID,
  label: LABEL,
  streamable: true,
  params,
  fields,
  kinds,
  views,
  intents: [...playbackIntents(players), { intent: FACTOR, run: async (target) => factor((target as Node | undefined)?.id) }],
  open: (values, sink, subscriber) => {
    const n = values.n as number
    return players.open(subscriber, new Player(sieve(n), sieveProjector(), sink, deps, values.speed as Speed, `${CONTEXT_ID} n=${n}`))
  },
})
