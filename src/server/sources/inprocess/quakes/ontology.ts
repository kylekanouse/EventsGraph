import { EntityType } from '../../../../contract'
import { QUAKE } from './projection'

// How the two agencies' reports of one quake combine: USGS first, and disagreement beyond these margins is shown.
export const QUAKE_TYPE: EntityType = {
  type: QUAKE,
  key: ['id'],
  properties: [
    { key: 'magnitude', type: 'number', tolerance: 0.2 },
    { key: 'depthKm', type: 'number', unit: 'km', tolerance: 15 },
  ],
}
