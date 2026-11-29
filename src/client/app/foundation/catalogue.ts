// The local assets foundations may name, each with the credit shown while it is visible. A source can name an
// asset only by id here, so it can never make the browser fetch anything else.
export interface CatalogueEntry {
  url: string
  credit: string
  licence: string
}

export const CATALOGUE: Record<string, CatalogueEntry> = {
  'ne-110m-coastlines': { url: './assets/foundation/ne-110m-coastlines.json', credit: 'Coastlines: Natural Earth', licence: 'public domain' },
  'pb2002-boundaries': { url: './assets/foundation/pb2002-boundaries.json', credit: 'Plate boundaries: Peter Bird (2003), PB2002; conversion by Hugo Ahlenius, Nordpil', licence: 'ODC-By 1.0' },
}

// Polylines as flat [lon, lat, lon, lat, …] lists.
export interface LineAsset {
  lines: number[][]
}

export interface LabelAsset {
  labels: Array<{ text: string, lon: number, lat: number }>
}

export const creditLine = (entry: CatalogueEntry): string => `${entry.credit} (${entry.licence})`
