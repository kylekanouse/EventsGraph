import { Activity, Link, ManifestContext, Node, ParamsSchema, Payload, ViewSpec } from '../../../../../contract'
import { ContextDefinition } from '../../defineOracle'
import { CollatzEvent, CollatzState, MAX_STARTS, collatz, collatzNext } from '../domain/collatz'
import { PlaybackDeps, Player, Players, Projector, SPEEDS, Speed } from '../playback/Player'
import { playbackIntents } from '../playback/intents'

export const CONTEXT_ID: string = 'collatz'

const numberOf = (state: CollatzState, n: number): Node => {
  const facts = state.values.get(n) as { steps: number, peak: number }
  return { id: String(n), label: String(n), kind: 'CollatzNumber', attrs: { value: n, steps: facts.steps, peak: facts.peak, peakLog: Number(Math.log10(facts.peak).toFixed(4)) } }
}

const stepFrom = (n: number): Link[] => n === 1 ? [] : [{ source: String(n), target: String(collatzNext(n)), kind: 'goesTo' }]

/**
 * collatzProjector
 *
 * @description Each value reached, with its steps to 1 and its peak on the way, linked to the value it goes to; each
 *              start adds its new values and a walk down its path.
 */

export const collatzProjector = (): Projector<CollatzEvent, CollatzState> => {
  let count = 0
  return {
    snapshot: (state, at) => {
      const values = [...state.values.keys()]
      return { type: 'snapshot', at, graph: { nodes: values.map((n) => numberOf(state, n)), links: values.flatMap(stepFrom) } }
    },
    payloads: (events, state, at) => {
      const nodes: Node[] = [], links: Link[] = [], activities: Activity[] = []
      events.forEach((event) => {
        event.added.forEach((n) => { nodes.push(numberOf(state, n)); links.push(...stepFrom(n)) })
        const facts = state.values.get(event.start) as { steps: number, peak: number }
        activities.push({ id: `cz${++count}`, at, kind: 'StartFollowed', node: String(event.start), label: `${event.start} reaches 1 in ${facts.steps} steps, peaking at ${facts.peak.toLocaleString('en-GB')}` })
      })
      const delta: Payload[] = nodes.length ? [{ type: 'delta', at, delta: { upsertNodes: nodes, ...(links.length ? { upsertLinks: links } : {}) } }] : []
      return [...delta, ...activities.map((activity): Payload => ({ type: 'activity', activity }))]
    },
  }
}

const params: ParamsSchema = {
  type: 'object',
  properties: {
    starts: { type: 'integer', title: 'Starts', minimum: 2, maximum: MAX_STARTS, default: 100, description: `Follows every start from 1 to this, up to ${MAX_STARTS.toLocaleString('en-GB')}` },
    speed: { type: 'integer', title: 'Starts a second', enum: [...SPEEDS], default: 10, description: 'How fast your own run follows starts' },
  },
}

const fields: NonNullable<ManifestContext['fields']> = {
  node: [
    { key: 'steps', label: 'Steps to 1', type: 'number', role: 'position' },
    { key: 'peak', label: 'Largest value on the way to 1', type: 'number', role: 'primary' },
    { key: 'peakLog', label: 'Power of ten of the largest value', type: 'number', role: 'position' },
    { key: 'value', label: 'Number', type: 'number', role: 'detail' },
  ],
}

const kinds: NonNullable<ManifestContext['kinds']> = {
  node: [{ kind: 'CollatzNumber', label: 'Number', plural: 'Numbers' }],
  link: [{ kind: 'goesTo', label: 'goes to', inverseLabel: 'comes from' }],
  activity: [{ kind: 'StartFollowed', label: 'Start followed to 1', outcome: 'ok', retain: { count: 60 } }],
}

const views: ViewSpec[] = [
  { id: 'tree', label: 'Tree', space: { system: 'cartesian' }, unplaced: 'free', navigation: { desktop: 'orbit', headset: 'grab' } },
  {
    id: 'steps', label: 'Steps to 1',
    space: { system: 'cartesian', y: { property: 'steps', domain: [0, 180], range: [-250, 250], constraint: 'pin', label: 'Steps to 1' } },
    unplaced: 'free',
    foundation: [{ id: 'steps', label: 'Steps to 1', hint: 'How many steps each number takes to reach 1', primitive: 'axis', generate: { axis: 'y', ticks: { step: 20 } }, style: { color: 'ground.line', opacity: 0.7 } }],
    navigation: { desktop: 'orbit', headset: 'grab' },
  },
  {
    id: 'peak', label: 'Peak',
    space: { system: 'cartesian', y: { property: 'peakLog', domain: [0, 6], range: [-250, 250], constraint: 'pin', label: 'Largest value on the way to 1' } },
    unplaced: 'free',
    foundation: [{ id: 'peak', label: 'Peak', hint: 'The largest value on each number\'s way to 1, as a power of ten', primitive: 'axis', generate: { axis: 'y', ticks: { step: 1, format: 'power' } }, style: { color: 'ground.line', opacity: 0.7 } }],
    navigation: { desktop: 'orbit', headset: 'grab' },
  },
]

/**
 * collatzContext
 *
 * @description Collatz trajectories from 1, 2, 3 … joined into one tree that falls to 1, in each viewer's run. The
 *              conjecture that every start reaches 1 is unproved; this shows only the starts it follows.
 */

export const collatzContext = (players: Players, deps: PlaybackDeps): ContextDefinition => ({
  id: CONTEXT_ID, label: 'Collatz tree', streamable: true, params, fields, kinds, views,
  intents: playbackIntents(players),
  open: (values, sink, subscriber) => players.open(subscriber, new Player(collatz(values.starts as number), collatzProjector(), sink, deps, values.speed as Speed, `${CONTEXT_ID} starts=${values.starts}`)),
})
