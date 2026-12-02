import { ContextDefinition } from '../../defineOracle'
import { galtonBoard } from '../domain/galton'
import { PlaybackDeps, Player, Players, Speed } from '../playback/Player'
import { playbackIntents } from '../playback/intents'
import { galtonProjector } from './adapter/project'
import { CONTEXT_ID, LABEL, fields, kinds, params, views } from './manifest'

/**
 * galtonContext
 *
 * @description Balls falling through rows of pegs into bins, stacking towards the binomial counts, in each viewer's
 *              own run.
 */

export const galtonContext = (players: Players, deps: PlaybackDeps): ContextDefinition => ({
  id: CONTEXT_ID,
  label: LABEL,
  streamable: true,
  params,
  fields,
  kinds,
  views,
  intents: playbackIntents(players),
  open: (values, sink, subscriber) => {
    const rows = values.rows as number, balls = values.balls as number, seed = values.seed as number
    return players.open(subscriber, new Player(galtonBoard(rows, balls, seed), galtonProjector(), sink, deps, values.speed as Speed, `${CONTEXT_ID} rows=${rows} balls=${balls} seed=${seed}`))
  },
})
