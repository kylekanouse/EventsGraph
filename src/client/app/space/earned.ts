import { CompleteView, Coordinate, FoundationSpec } from '../../../contract'
import { DEFAULT_THEME, Theme } from '../../theme'
import GROUND from './ground.json'

type Coordinates = Partial<Record<Coordinate, number>>

// A space is offered once at least this share of what is shown can be placed in it. Below it, most bodies would sit
// off the map, pulled in only by their relations.
export const EARN_SHARE: number = 0.5

type GroundEntry = Omit<FoundationSpec, 'style'> & { ground: string, opacity: number }

// The ground's geometry is data; its colours are the theme's ground roles.
const ground = (theme: Theme, set: keyof typeof GROUND): FoundationSpec[] => (GROUND[set] as GroundEntry[])
  .map(({ ground: role, opacity, ...entry }) => ({ ...entry, style: { color: theme.hex(`ground.${role}`), opacity } }))

interface Earnable { view: CompleteView, needs: Coordinate[] }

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
]

/**
 * earnedViews
 *
 * @description The spaces what is shown has earned: each one whose coordinates enough of it carries, by role and
 *              never by field name, so sources that spell latitude differently share one map. Network comes only
 *              with another space, as the way back to the plain layout.
 */

export const earnedViews = (shown: ReadonlyArray<Coordinates>, catalogue: Earnable[] = spaceCatalogue()): CompleteView[] => {
  if (!shown.length) { return [] }
  const earned = catalogue.filter(({ needs }) => needs.length > 0 && shown.filter((c) => needs.every((n) => c[n] !== undefined)).length / shown.length >= EARN_SHARE)
  return earned.length ? catalogue.filter(({ needs }) => !needs.length).concat(earned).map(({ view }) => view) : []
}
