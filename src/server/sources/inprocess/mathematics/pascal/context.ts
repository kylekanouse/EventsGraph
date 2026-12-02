import { Activity, Link, ManifestContext, Node, ParamsSchema, Payload, ViewSpec } from '../../../../../contract'
import { ContextDefinition } from '../../defineOracle'
import { exact } from '../domain/exact'
import { MAX_MODULUS, MAX_PASCAL_ROWS, PascalEvent, PascalState, pascal } from '../domain/pascal'
import { PlaybackDeps, Player, Players, Projector, SPEEDS, Speed } from '../playback/Player'
import { playbackIntents } from '../playback/intents'

export const CONTEXT_ID: string = 'pascal'

const entryId = (n: number, k: number): string => `C(${n},${k})`

export const entryOf = (state: PascalState, n: number, k: number): Node => {
  const value = state.entry(n, k)
  return {
    id: entryId(n, k), kind: 'PascalEntry',
    attrs: { residue: String(value % BigInt(state.m)), exact: exact(value).text(60), n, k, across: k - n / 2, row: n },
  }
}

const above = (n: number, k: number): Link[] => n === 0 ? [] : [k - 1, k].filter((j) => j >= 0 && j <= n - 1).map((j) => ({ source: entryId(n - 1, j), target: entryId(n, k), kind: 'addsInto' }))

/**
 * pascalProjector
 *
 * @description Each entry C(n, k) with its exact value as text and its residue mod m as a nominal value, linked from
 *              the two entries above it that add into it, one row at a time.
 */

export const pascalProjector = (): Projector<PascalEvent, PascalState> => {
  let count = 0
  const row = (state: PascalState, n: number): { nodes: Node[], links: Link[] } => {
    const ks = Array.from({ length: n + 1 }, (_v, k) => k)
    return { nodes: ks.map((k) => entryOf(state, n, k)), links: ks.flatMap((k) => above(n, k)) }
  }
  return {
    snapshot: (state, at) => {
      const rows = Array.from({ length: state.rows }, (_v, n) => row(state, n))
      return { type: 'snapshot', at, graph: { nodes: rows.flatMap((r) => r.nodes), links: rows.flatMap((r) => r.links) } }
    },
    payloads: (events, state, at) => events.flatMap((event): Payload[] => {
      const { nodes, links } = row(state, event.row)
      const activity: Activity = { id: `pa${++count}`, at, kind: 'RowAdded', node: entryId(event.row, 0), label: `Row ${event.row}: each entry the sum of the two above it` }
      return [{ type: 'delta', at, delta: { upsertNodes: nodes, ...(links.length ? { upsertLinks: links } : {}) } }, { type: 'activity', activity }]
    }),
  }
}

const params: ParamsSchema = {
  type: 'object',
  properties: {
    rows: { type: 'integer', title: 'Rows', minimum: 2, maximum: MAX_PASCAL_ROWS, default: 64, description: `Rows 0 to rows − 1, up to ${MAX_PASCAL_ROWS}` },
    m: { type: 'integer', title: 'Modulus', minimum: 2, maximum: MAX_MODULUS, default: 2, description: 'Each entry is coloured by its remainder on division by m' },
    speed: { type: 'integer', title: 'Rows a second', enum: [...SPEEDS], default: 10, description: 'How fast your own run adds rows' },
  },
}

const fields: NonNullable<ManifestContext['fields']> = {
  node: [
    { key: 'exact', label: 'C(n, k), exactly', role: 'primary' },
    { key: 'residue', label: 'Remainder mod m', role: 'primary' },
    { key: 'n', label: 'Row n', type: 'number', role: 'secondary' },
    { key: 'k', label: 'Place k', type: 'number', role: 'secondary' },
    { key: 'across', label: 'Across, k − n/2', type: 'number', role: 'position' },
    { key: 'row', label: 'Row', type: 'number', role: 'position' },
  ],
}

const kinds: NonNullable<ManifestContext['kinds']> = {
  node: [{ kind: 'PascalEntry', label: 'Entry', plural: 'Entries' }],
  link: [{ kind: 'addsInto', label: 'adds into', inverseLabel: 'is the sum of' }],
  activity: [{ kind: 'RowAdded', label: 'Row added', outcome: 'ok', retain: { count: 60 } }],
}

const views: ViewSpec[] = [{
  id: 'triangle', label: 'Triangle',
  space: {
    system: 'cartesian',
    x: { property: 'across', domain: [-MAX_PASCAL_ROWS / 2, MAX_PASCAL_ROWS / 2], range: [-320, 320], constraint: 'pin', label: 'Across' },
    y: { property: 'row', domain: [0, MAX_PASCAL_ROWS - 1], range: [300, -335], constraint: 'pin', label: 'Row' },
    // A range of zero width holds the triangle in one plane.
    z: { property: 'row', domain: [0, 1], range: [0, 0], constraint: 'pin' },
  },
  layers: [{ id: 'relation:addsInto', visible: false }],
  navigation: { desktop: 'orbit', headset: 'grab' },
}]

/**
 * pascalContext
 *
 * @description Pascal's triangle mod m, row by row, in each viewer's run: for m = 2 the odd entries draw Sierpinski's
 *              triangle.
 */

export const pascalContext = (players: Players, deps: PlaybackDeps): ContextDefinition => ({
  id: CONTEXT_ID, label: 'Pascal\'s triangle mod m', streamable: true, params, fields, kinds, views,
  intents: playbackIntents(players),
  open: (values, sink, subscriber) => players.open(subscriber, new Player(pascal(values.rows as number, values.m as number), pascalProjector(), sink, deps, values.speed as Speed, `${CONTEXT_ID} rows=${values.rows} m=${values.m}`)),
})
