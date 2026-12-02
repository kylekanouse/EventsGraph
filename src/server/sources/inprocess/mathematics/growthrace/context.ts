import { ContextDefinition } from '../../defineOracle'
import { growthRace } from '../domain/growthRace'
import { PlaybackDeps, Player, Players, Speed } from '../playback/Player'
import { playbackIntents } from '../playback/intents'
import { growthRaceProjector } from './adapter/project'
import { CONTEXT_ID, LABEL, fields, kinds, params, views } from './manifest'

/**
 * growthRaceContext
 *
 * @description n, n log₂ n, n², 2ⁿ and n! climbing together as n grows, placed by their power of ten, in each
 *              viewer's own run.
 */

export const growthRaceContext = (players: Players, deps: PlaybackDeps): ContextDefinition => ({
  id: CONTEXT_ID,
  label: LABEL,
  streamable: true,
  params,
  fields,
  kinds,
  views,
  intents: playbackIntents(players),
  open: (values, sink, subscriber) => players.open(subscriber, new Player(growthRace(values.upTo as number), growthRaceProjector(), sink, deps, values.speed as Speed, `${CONTEXT_ID} upTo=${values.upTo}`)),
})
