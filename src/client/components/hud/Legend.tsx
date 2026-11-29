import React from 'react'
import { Box, Checkbox, Typography } from '@mui/material'
import { LegendSection } from '../../viewmodel/legend'
import ViewFilter from '../../viewmodel/ViewFilter'
import { SectionTitle, SwatchDot } from './parts'

/**
 * Legend
 *
 * @description What each colour, size and particle means, read back from the encoding. Kind rows double as the
 *              kind filter.
 */

const Legend = ({ sections, filter }: { sections: LegendSection[], filter: ViewFilter }) => (
  <Box className="eg-legend">
    {sections.map((section) => (
      <Box key={section.title}>
        <SectionTitle>{section.title}</SectionTitle>
        {section.rows.map((row, i) => (
          <Box key={`${row.label}-${i}`} sx={{ display: 'flex', alignItems: 'center', gap: 1, minHeight: 26 }}>
            {row.kind !== undefined && (
              <Checkbox
                size="small"
                checked={!filter.isHidden(row.kind)}
                onChange={(e) => filter.setHidden(row.kind as string, !e.target.checked)}
                inputProps={{ 'aria-label': `Show ${row.label}` }}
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
)

export default Legend
