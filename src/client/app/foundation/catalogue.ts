// Asset file shapes. Polylines as flat [lon, lat, lon, lat, …] lists.
export interface LineAsset {
  lines: number[][]
}

// Polygons, each a list of rings as flat [lon, lat, …] lists: the outline first, then its holes.
export interface AreaAsset {
  areas: number[][][]
}

export interface LabelAsset {
  labels: Array<{ text: string, lon: number, lat: number }>
}
