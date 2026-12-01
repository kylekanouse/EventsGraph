import placesData from '../data/places.json'
import { PlacesData, readPlaces } from '../domain/places'
import { DomainEvent, STEP_MS, Scale, SupplyWorld } from '../domain/model'
import { buildNetwork } from '../domain/network'
import { advance } from '../domain/simulation'
import { Storyline, applyStep, dueSteps } from '../domain/scenarios'

export const PLACES = readPlaces(placesData as unknown as PlacesData)

const built = new Map<string, SupplyWorld>()

export const world = (scale: Scale = 'small', seed: number = 1): SupplyWorld => buildNetwork(scale, seed, PLACES)

export const sharedWorld = (scale: Scale, seed: number = 1): SupplyWorld => {
  const key = `${scale}|${seed}`
  if (!built.has(key)) { built.set(key, world(scale, seed)) }
  return built.get(key) as SupplyWorld
}

// Steps the world hour by hour through a storyline, calling `each` after every hour.
export const play = (w: SupplyWorld, story: Storyline, hours: number, each: (events: DomainEvent[], hour: number) => void = () => {}): void => {
  for (let hour = 1; hour <= hours; hour++) {
    const before = w.simMs
    const events = advance(w, STEP_MS)
    dueSteps(story, before, w.simMs).forEach((step) => events.push(...applyStep(w, step).events))
    each(events, hour)
  }
}
