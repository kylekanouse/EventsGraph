// Asset file shapes. Polylines as flat [lon, lat, lon, lat, …] lists, or flat pairs of values of the axes named in
// `generate.on`.
export interface LineAsset {
  lines: number[][]
}

// Polygons, each a list of rings as flat [lon, lat, …] lists: the outline first, then its holes.
export interface AreaAsset {
  areas: number[][][]
}

// A label is placed by longitude and latitude on a sphere, or by `at`, a pair of values of the axes the foundation
// names in `generate.on`, in a cartesian or polar space.
export interface LabelAsset {
  labels: Array<{ text: string, lon?: number, lat?: number, at?: [number, number] }>
}
