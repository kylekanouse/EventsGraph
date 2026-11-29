// Asset file shapes. Polylines as flat [lon, lat, lon, lat, …] lists.
export interface LineAsset {
  lines: number[][]
}

export interface LabelAsset {
  labels: Array<{ text: string, lon: number, lat: number }>
}
