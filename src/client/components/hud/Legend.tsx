import React from 'react'
import { Box, Checkbox, Typography } from '@mui/material'
import { LegendSection } from '../../viewmodel/legend'
import Layers, { LayersState } from '../../viewmodel/Layers'
import { SectionTitle, SwatchDot } from './parts'

/**
 * Legend
 *
 * @description What each colour, size and particle means, read back from the encoding. Kind rows show and hide
 *              their kind's layer.
 */

// Memoised: the legend changes with the scene and the layers, not with every event-log update around it.
const Legend = React.memo(({ sections, layers }: { sections: LegendSection[], layers: Layers, state: LayersState }) => (
  <Box className="eg-legend">
    {sections.map((section) => (
      <Box key={section.title}>
        <SectionTitle>{section.title}</SectionTitle>
        {section.rows.map((row, i) => (
          <Box key={`${row.label}-${i}`} sx={{ display: 'flex', alignItems: 'center', gap: 1, minHeight: 26 }}>
            {row.kind !== undefined && (
              <Checkbox
                size="small"
                checked={!layers.isKindHidden(row.kind)}
                onChange={(e) => layers.setKindHidden(row.kind, !e.target.checked)}
                slotProps={{ input: { 'aria-label': `Show ${row.label}` } }}
                sx={{ p: 0.25 }}
              />
            )}
            <SwatchDot swatch={row.swatch} shape={row.shape} ring={row.ring} />
            <Typography variant="body2" sx={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {row.label}{row.detail && <Box component="span" sx={{ color: 'text.secondary' }}> · {row.detail}</Box>}
            </Typography>
            {row.count !== undefined && <Typography variant="body2" sx={{ color: 'text.secondary' }}>{row.count}</Typography>}
          </Box>
        ))}
      </Box>
    ))}
  </Box>
))

Legend.displayName = 'Legend'

export default Legend
