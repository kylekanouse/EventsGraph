import { AxisSpec, CompleteView, Coordinate, FoundationSpec, relationLayer } from '../../../contract'
import { DEFAULT_THEME, Theme } from '../../theme'
import GROUND from './ground.json'

type Coordinates = Partial<Record<Coordinate, number>>

// A space is offered once at least this share of what is shown can be placed in it. Below it, most bodies would sit
// off the map, pulled in only by their relations.
export const EARN_SHARE: number = 0.5

// A log line is offered once what is shown spans more than this many decades.
export const LOG_DECADES: number = 2

type GroundEntry = Omit<FoundationSpec, 'style'> & { ground: string, opacity: number }

// The ground's geometry is data; its colours are the theme's ground roles.
const ground = (theme: Theme, set: keyof typeof GROUND): FoundationSpec[] => (GROUND[set] as GroundEntry[])
  .map(({ ground: role, opacity, ...entry }) => ({ ...entry, style: { color: theme.hex(`ground.${role}`), opacity } }))

export interface Earnable {
  view: CompleteView
  needs: Coordinate[]
  // A further condition on what is shown, beyond carrying the coordinates.
  when?: (shown: ReadonlyArray<Coordinates>) => boolean
  // The view fitted to what is shown when it is earned.
  fit?: (view: CompleteView, shown: ReadonlyArray<Coordinates>) => CompleteView
  // Starts with every relation of the context hidden, so links do not cover what the space is read for.
  quietRelations?: boolean
}

const valuesOf = (shown: ReadonlyArray<Coordinates>): number[] => shown.flatMap((c) => c.value === undefined ? [] : [c.value])

const logWorthy = (shown: ReadonlyArray<Coordinates>): boolean => {
  const values = valuesOf(shown)
  if (!values.length || values.some((v) => v <= 0)) { return false }
  return Math.log10(Math.max(...values) / Math.min(...values)) > LOG_DECADES
}

// The domain is what is shown, so the line fits the data whatever its size; an empty span is widened to one unit.
const fitValue = (view: CompleteView, shown: ReadonlyArray<Coordinates>): CompleteView => {
  if (view.space.system !== 'cartesian' || !view.space.x) { return view }
  const log = view.space.x.scale === 'log'
  const values = valuesOf(shown).filter((v) => !log || v > 0)
  if (!values.length) { return view }
  const lo = Math.min(...values), hi = Math.max(...values)
  const domain: [number, number] = lo === hi ? (log ? [lo / 10, hi * 10] : [lo - 0.5, hi + 0.5]) : [lo, hi]
  return { ...view, space: { ...view.space, x: { ...view.space.x, domain } } }
}

const VALUE_LINE: AxisSpec = { coordinate: 'value', range: [-400, 400], constraint: 'pin', label: 'Value' }

// Every body sits on the line itself, so its place is its value and nothing else; bodies close in value overlap.
const ON_LINE: AxisSpec = { coordinate: 'value', domain: [0, 1], range: [0, 0], constraint: 'pin' }

// Distribution's spaces: what the viewer can offer for any data, earned by the coordinates it carries. Network leads,
// so earning a map never changes which view a context opens on.
export const spaceCatalogue = (theme: Theme = DEFAULT_THEME): Earnable[] => [
  { needs: [], view: { id: 'network', label: 'Network', space: { system: 'cartesian' } } },
  {
    needs: ['latitude', 'longitude'],
    view: {
      id: 'map', label: 'Map', space: { system: 'spherical', projection: 'table', lat: { coordinate: 'latitude' }, lon: { coordinate: 'longitude' } },
      scale: { metres: 1.5, height: 1 }, foundation: ground(theme, 'geographic'), navigation: { desktop: 'fly', headset: 'grab' },
    },
  },
  {
    needs: ['latitude', 'longitude'],
    view: {
      id: 'globe', label: 'Globe', space: { system: 'spherical', projection: 'globe', lat: { coordinate: 'latitude' }, lon: { coordinate: 'longitude' } },
      scale: { metres: 1.5, height: 1.2 }, foundation: ground(theme, 'geographic'), navigation: { desktop: 'orbit', headset: 'grab' },
    },
  },
  {
    needs: ['value'],
    fit: fitValue,
    quietRelations: true,
    view: {
      id: 'line', label: 'Number line', space: { system: 'cartesian', x: VALUE_LINE, y: ON_LINE, z: ON_LINE }, unplaced: 'free',
      foundation: ground(theme, 'numeric'), navigation: { desktop: 'orbit', headset: 'grab' },
    },
  },
  {
    needs: ['value'],
    when: logWorthy,
    fit: fitValue,
    quietRelations: true,
    view: {
      id: 'line-log', label: 'Number line (log)', space: { system: 'cartesian', x: { ...VALUE_LINE, scale: 'log' }, y: ON_LINE, z: ON_LINE }, unplaced: 'free',
      foundation: ground(theme, 'numeric-log'), navigation: { desktop: 'orbit', headset: 'grab' },
    },
  },
]

/**
 * earnedViews
 *
 * @description The spaces what is shown has earned: each one whose coordinates enough of it carries, by role and
 *              never by field name, so sources that spell latitude differently share one map. Network comes only
 *              with another space, as the way back to the plain layout. A space fitted to what is shown is fitted
 *              once, when first earned, and kept in `held`, so data arriving later never rescales it or takes it away.
 *              A space that reads quietly starts with each of the context's `relations` hidden.
 */

export const earnedViews = (shown: ReadonlyArray<Coordinates>, catalogue: Earnable[] = spaceCatalogue(), held: Map<string, CompleteView> = new Map(), relations: ReadonlyArray<string> = []): CompleteView[] => {
  if (!shown.length) { return [] }
  // A fitted space once earned stays offered, so a space does not come and go as data streams in.
  const earned = catalogue.filter(({ view, needs, when }) => needs.length > 0 && (held.has(view.id)
    || (shown.filter((c) => needs.every((n) => c[n] !== undefined)).length / shown.length >= EARN_SHARE && (!when || when(shown)))))
  if (!earned.length) { return [] }
  const quieted = (view: CompleteView, quiet: boolean | undefined): CompleteView => quiet && relations.length
    ? { ...view, layers: [...(view.layers ?? []), ...relations.map((kind) => ({ id: relationLayer(kind), visible: false }))] }
    : view
  const fitted = ({ view, fit, quietRelations }: Earnable): CompleteView => {
    if (!fit) { return quieted(view, quietRelations) }
    const kept = held.get(view.id)
    if (kept) { return kept }
    const made = quieted(fit(view, shown), quietRelations)
    held.set(view.id, made)
    return made
  }
  return catalogue.filter(({ needs }) => !needs.length).concat(earned).map(fitted)
}
