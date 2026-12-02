import { Asset } from '../../contract'

// The assets Events Graph ships in public/assets/foundation/, built by `npm run build:foundation` and, for its own
// reference curves and landmarks, `npm run build:reference`.
export const BUILTIN_ASSETS: Asset[] = [
  { id: 'ne-110m-coastlines', primitive: 'lines', file: 'assets/foundation/ne-110m-coastlines.json', credit: 'Coastlines: Natural Earth', licence: 'public domain' },
  { id: 'sample-floor-plan', primitive: 'image', file: 'assets/foundation/sample-floor-plan.svg', credit: 'Floor plan: Events Graph sample (illustrative)', licence: 'Apache-2.0' },
  { id: 'pb2002-boundaries', primitive: 'lines', file: 'assets/foundation/pb2002-boundaries.json', credit: 'Plate boundaries: Peter Bird (2003), PB2002; conversion by Hugo Ahlenius, Nordpil', licence: 'ODC-By 1.0' },
  { id: 'ne-110m-borders', primitive: 'lines', file: 'assets/foundation/ne-110m-borders.json', credit: 'Country borders: Natural Earth', licence: 'public domain' },
  { id: 'ne-110m-land', primitive: 'areas', file: 'assets/foundation/ne-110m-land.json', credit: 'Land: Natural Earth', licence: 'public domain' },
  { id: 'curve-x-over-ln-x', primitive: 'lines', file: 'assets/foundation/curve-x-over-ln-x.json', credit: 'Reference curve x / ln x: Events Graph (computed)', licence: 'Apache-2.0' },
  { id: 'curve-identity', primitive: 'lines', file: 'assets/foundation/curve-identity.json', credit: 'Reference curve y = x: Events Graph (computed)', licence: 'Apache-2.0' },
  { id: 'landmarks-powers-of-ten', primitive: 'labels', file: 'assets/foundation/landmarks-powers-of-ten.json', credit: 'Landmarks: Events Graph', licence: 'Apache-2.0' },
  { id: 'landmarks-power-exponents', primitive: 'labels', file: 'assets/foundation/landmarks-power-exponents.json', credit: 'Landmarks: Events Graph', licence: 'Apache-2.0' },
]

// The operator's entries replace built-in ones with the same id.
export const catalogueOf = (operator: ReadonlyArray<Asset> = []): Asset[] => {
  const byId = new Map(BUILTIN_ASSETS.map((asset) => [asset.id, asset]))
  operator.forEach((asset) => byId.set(asset.id, asset))
  return [...byId.values()]
}
