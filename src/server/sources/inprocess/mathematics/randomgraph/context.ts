import { ContextDefinition } from '../../defineOracle'
import { GraphModel, randomGraph } from '../domain/randomGraph'
import { PlaybackDeps, Player, Players, Speed } from '../playback/Player'
import { playbackIntents } from '../playback/intents'
import { randomGraphProjector } from './adapter/project'
import { CONTEXT_ID, LABEL, fields, kinds, params, views } from './manifest'

// A join into a large component touches every vertex in it, so steps are sent together once a second.
const BATCH_MS: number = 1000

/**
 * randomGraphContext
 *
 * @description A graph growing edge by edge from a seed, its components joining, in each viewer's own run.
 */

export const randomGraphContext = (players: Players, deps: PlaybackDeps): ContextDefinition => ({
  id: CONTEXT_ID,
  label: LABEL,
  streamable: true,
  params,
  fields,
  kinds,
  views,
  intents: playbackIntents(players),
  open: (values, sink, subscriber) => {
    const model = values.model as GraphModel, n = values.n as number, seed = values.seed as number
    return players.open(subscriber, new Player(randomGraph(model, n, seed), randomGraphProjector(), sink, deps, values.speed as Speed, `${CONTEXT_ID} ${model} n=${n} seed=${seed}`, { batchMs: BATCH_MS }))
  },
})
