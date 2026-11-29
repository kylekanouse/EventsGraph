export interface Located {
  lat: number
  lon: number
  // Milliseconds since the epoch.
  time: number
  magnitude?: number
}

export interface AssociationTolerances {
  collectDeg: number
  collectSec: number
  misfitKm: number
  misfitSec: number
  misfitMag: number
}

// The defaults EMSC's EventID service documents; it says they were tested for events above magnitude 4.5.
export const EVENTID_DEFAULTS: AssociationTolerances = { collectDeg: 1.5, collectSec: 60, misfitKm: 105, misfitSec: 13, misfitMag: 0.8 }

const EARTH_RADIUS_KM: number = 6371

const radians = (deg: number): number => deg * Math.PI / 180

export const angularDistanceDeg = (a: { lat: number, lon: number }, b: { lat: number, lon: number }): number => {
  const dLat = radians(b.lat - a.lat), dLon = radians(b.lon - a.lon)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(radians(a.lat)) * Math.cos(radians(b.lat)) * Math.sin(dLon / 2) ** 2
  return 2 * Math.asin(Math.min(1, Math.sqrt(h))) * 180 / Math.PI
}

export const distanceKm = (a: { lat: number, lon: number }, b: { lat: number, lon: number }): number =>
  radians(angularDistanceDeg(a, b)) * EARTH_RADIUS_KM

/**
 * misfit
 *
 * @description How far apart two reports of an event are, by the rule EMSC's EventID service documents: candidates
 *              lie within collectDeg and collectSec; misfit = dloc/misfitKm + dt/misfitSec + dmag/misfitMag; and at
 *              least two of the three differences must be under 1.2 times their tolerance. Undefined when the two
 *              cannot be the same event. A missing magnitude contributes nothing and cannot count towards the two.
 */

export const misfit = (a: Located, b: Located, tolerances: AssociationTolerances = EVENTID_DEFAULTS): number | undefined => {

  const dtSec = Math.abs(a.time - b.time) / 1000
  if (dtSec > tolerances.collectSec || angularDistanceDeg(a, b) > tolerances.collectDeg) { return undefined }

  const dKm = distanceKm(a, b)
  const dMag = a.magnitude !== undefined && b.magnitude !== undefined ? Math.abs(a.magnitude - b.magnitude) : undefined

  const close = [dKm < 1.2 * tolerances.misfitKm, dtSec < 1.2 * tolerances.misfitSec, dMag !== undefined && dMag < 1.2 * tolerances.misfitMag]
  if (close.filter(Boolean).length < 2) { return undefined }

  return dKm / tolerances.misfitKm + dtSec / tolerances.misfitSec + (dMag ?? 0) / tolerances.misfitMag
}

/**
 * associate
 *
 * @description Pairs reports from two sources one to one, lowest misfit first. Each pair is [index in a, index in b,
 *              misfit].
 */

export const associate = (a: ReadonlyArray<Located>, b: ReadonlyArray<Located>, tolerances: AssociationTolerances = EVENTID_DEFAULTS): Array<[number, number, number]> => {

  const candidates: Array<[number, number, number]> = []
  a.forEach((left, i) => b.forEach((right, j) => {
    const score = misfit(left, right, tolerances)
    if (score !== undefined) { candidates.push([i, j, score]) }
  }))
  candidates.sort((x, y) => x[2] - y[2])

  const usedA = new Set<number>(), usedB = new Set<number>(), pairs: Array<[number, number, number]> = []
  candidates.forEach(([i, j, score]) => {
    if (usedA.has(i) || usedB.has(j)) { return }
    usedA.add(i)
    usedB.add(j)
    pairs.push([i, j, score])
  })
  return pairs
}
