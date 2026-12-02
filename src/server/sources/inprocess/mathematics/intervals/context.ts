import { ActionResult, Intent, Link, ManifestContext, Node, ViewSpec } from '../../../../../contract'
import { Subscriber, subscriberKey } from '../../../OracleAdapter'
import { ContextDefinition } from '../../defineOracle'
import { INTERVALS_LIMIT, Interval, childrenOf, decades, isPrimeBelowLimit, primesIn } from '../domain/primeIntervals'

export const CONTEXT_ID: string = 'prime-intervals'

// Provisional: what one viewer's expansions may add to the graph, well inside a feed's 100,000-node limit and small
// enough to stay readable.
export const VIEWER_BUDGET: number = 2000

const grouped = (n: number): string => n.toLocaleString('en-GB')

const intervalId = (i: Pick<Interval, 'start' | 'end'>): string => `${grouped(i.start)} to ${grouped(i.end - 1)}`

const estimateIn = (i: Interval): number => {
  const li = (x: number): number => x / Math.log(x)
  return Math.max(0, li(i.end) - li(Math.max(i.start, 2)))
}

export const intervalOf = (i: Interval): Node => {
  const primes = primesIn(i), width = i.end - i.start
  return {
    id: intervalId(i), label: intervalId(i), kind: 'Interval',
    attrs: { start: i.start, end: i.end - 1, depth: i.depth, primes, width, share: Number((100 * primes / width).toFixed(3)), estimate: Math.round(estimateIn(i)) },
  }
}

const numberOf = (n: number, depth: number): Node => ({
  id: String(n), label: String(n), kind: isPrimeBelowLimit(n) ? 'ListedPrime' : 'ListedNumber', attrs: { start: n, depth },
})

const within = (child: string, parent: Interval): Link => ({ source: child, target: intervalId(parent), kind: 'within' })

export const EXPAND: Intent = {
  intent: 'expand', label: 'Expand', target: 'node', on: 'Interval', effect: 'read', result: 'delta',
  description: 'Show this interval cut into ten smaller ones, or into its numbers once it holds ten or fewer, in your own view',
}

export const COLLAPSE: Intent = {
  intent: 'collapse', label: 'Collapse', target: 'node', on: 'Interval', effect: 'read', result: 'delta',
  description: 'Put back what expanding this interval showed, in your own view',
}

interface ViewerState {
  // Every interval the viewer is shown, by id.
  intervals: Map<string, Interval>
  // For each expanded interval, the ids its expansion added.
  expanded: Map<string, string[]>
  shown: number
}

/**
 * Expansions
 *
 * @description What each viewer has expanded, so a collapse removes exactly what its expansion showed and the budget
 *              holds.
 */

class Expansions {

  private _viewers: Map<string, ViewerState> = new Map()

  open(subscriber: Subscriber | undefined): () => void {
    if (!subscriber) { return () => {} }
    const key = subscriberKey(subscriber)
    this._viewers.set(key, { intervals: new Map(decades().map((i) => [intervalId(i), i])), expanded: new Map(), shown: 0 })
    return () => { this._viewers.delete(key) }
  }

  private _state(subscriber: Subscriber | undefined): ViewerState {
    const state = subscriber ? this._viewers.get(subscriberKey(subscriber)) : undefined
    if (!state) { throw new Error('Open this context in this feed first.') }
    return state
  }

  expand(id: string | undefined, subscriber: Subscriber | undefined): ActionResult {
    const state = this._state(subscriber), interval = id === undefined ? undefined : state.intervals.get(id)
    if (!interval || id === undefined) { throw new Error('Expand works on an interval your view shows.') }
    if (state.expanded.has(id)) { return { type: 'delta', delta: {} } }
    const children = childrenOf(interval)
    if (state.shown + children.length > VIEWER_BUDGET) {
      throw new Error(`Expanding ${id} would show more than ${grouped(VIEWER_BUDGET)} intervals and numbers in your view; collapse another first.`)
    }
    const numbers = typeof children[0] === 'number'
    const nodes = numbers ? (children as number[]).map((n) => numberOf(n, interval.depth + 1)) : (children as Interval[]).map(intervalOf)
    if (!numbers) { (children as Interval[]).forEach((child) => state.intervals.set(intervalId(child), child)) }
    state.expanded.set(id, nodes.map((node) => node.id))
    state.shown += nodes.length
    return { type: 'delta', delta: { upsertNodes: nodes, upsertLinks: nodes.map((node) => within(node.id, interval)) } }
  }

  collapse(id: string | undefined, subscriber: Subscriber | undefined): ActionResult {
    const state = this._state(subscriber)
    if (id === undefined || !state.expanded.has(id)) { return { type: 'delta', delta: {} } }
    const removed: string[] = []
    const drop = (key: string): void => {
      const children = state.expanded.get(key)
      if (!children) { return }
      state.expanded.delete(key)
      children.forEach((child) => { drop(child); state.intervals.delete(child); removed.push(child) })
    }
    drop(id)
    state.shown -= removed.length
    return { type: 'delta', delta: { removeNodes: removed } }
  }
}

const fields: NonNullable<ManifestContext['fields']> = {
  node: [
    { key: 'primes', label: 'Primes in it', type: 'number', role: 'primary' },
    { key: 'estimate', label: 'Estimate from n / ln n', type: 'number', role: 'secondary' },
    { key: 'share', label: 'Share that are prime', type: 'number', unit: '%', role: 'secondary' },
    { key: 'width', label: 'Numbers in it', type: 'number', role: 'detail' },
    { key: 'end', label: 'Last number', type: 'number', role: 'detail' },
    { key: 'start', label: 'First number', type: 'number', role: 'position' },
    { key: 'depth', label: 'Depth', type: 'number', role: 'position' },
  ],
}

const kinds: NonNullable<ManifestContext['kinds']> = {
  node: [
    { kind: 'Interval', label: 'Interval', plural: 'Intervals', magnitude: { from: 'primes', scale: 'log', domain: [1, 700000] } },
    { kind: 'ListedPrime', label: 'Prime', plural: 'Primes', fields: ['start', 'depth'] },
    { kind: 'ListedNumber', label: 'Not prime', plural: 'Not prime', fields: ['start', 'depth'] },
  ],
  link: [{ kind: 'within', label: 'lies within', inverseLabel: 'holds' }],
}

const DEPTHS = ['0', '1', '2', '3', '4', '5', '6', '7']

const views: ViewSpec[] = [{
  id: 'tree-over-line', label: 'Intervals over a line',
  space: {
    system: 'cartesian',
    x: { property: 'start', scale: 'log', domain: [2, INTERVALS_LIMIT], range: [-400, 400], constraint: 'pin', label: 'First number' },
    y: { property: 'depth', scale: 'ordinal', order: DEPTHS, range: [200, -200], constraint: 'pin', label: 'Depth' },
    // A range of zero width holds the intervals in one plane over their line.
    z: { property: 'depth', domain: [0, 1], range: [0, 0], constraint: 'pin' },
  },
  foundation: [{
    id: 'line', label: 'Number line (log)', hint: 'Each interval above its first number', primitive: 'axis',
    generate: { axis: 'x', ticks: { decades: true, format: 'words' } }, style: { color: 'ground.line', opacity: 0.7 },
  }],
  navigation: { desktop: 'orbit', headset: 'grab' },
}]

/**
 * primeIntervalsContext
 *
 * @description The primes below ten million counted in intervals, each sized by its count, which a viewer expands into
 *              smaller intervals and finally numbers, and collapses again, in their own view only.
 */

export const primeIntervalsContext = (): ContextDefinition => {
  const expansions = new Expansions()
  return {
    id: CONTEXT_ID, label: 'Prime intervals', streamable: false, fields, kinds, views,
    intents: [
      { intent: EXPAND, run: async (target, _params, subscriber) => expansions.expand((target as Node | undefined)?.id, subscriber) },
      { intent: COLLAPSE, run: async (target, _params, subscriber) => expansions.collapse((target as Node | undefined)?.id, subscriber) },
    ],
    open: (_values, sink, subscriber) => {
      const close = expansions.open(subscriber)
      sink({ type: 'snapshot', at: new Date().toISOString(), graph: { nodes: decades().map(intervalOf), links: [] } })
      return close
    },
  }
}
