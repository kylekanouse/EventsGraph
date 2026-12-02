import React from 'react'
import { Box, Chip, Tooltip, Typography } from '@mui/material'
import { ResolvedField } from '../../viewmodel/Semantics'
import { Swatch, cssColour } from '../../viewmodel/legend'
import { DEFAULT_THEME } from '../../theme'

const roleColour = (role: string): string => DEFAULT_THEME.hex(role)

export const SwatchDot = ({ swatch, shape = 'dot', size = 12, ring }: { swatch?: Swatch, shape?: string, size?: number, ring?: string }) => {
  const color = cssColour(swatch, roleColour) ?? roleColour('text.disabled')
  if (shape === 'ring') { return <Box component="span" sx={{ display: 'inline-block', width: size + 2, height: size + 2, borderRadius: '50%', border: `${ring === 'double' ? 4 : 2}px ${ring === 'double' ? 'double' : ring === 'dashed' ? 'dashed' : 'solid'} ${color}`, flex: 'none' }} /> }
  if (shape === 'diamond') { return <Box component="span" sx={{ display: 'inline-block', width: size - 2, height: size - 2, transform: 'rotate(45deg)', bgcolor: color, mx: '1px', flex: 'none' }} /> }
  if (shape === 'line') { return <Box component="span" sx={{ display: 'inline-block', width: size + 6, height: 2, bgcolor: color, flex: 'none' }} /> }
  if (shape === 'pulse') { return <Box component="span" sx={{ display: 'inline-block', width: size, height: size, borderRadius: '50%', border: `2px solid ${color}`, flex: 'none' }} /> }
  if (shape === 'particle') { return <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: '2px', flex: 'none' }}>{[4, 6, 8].map((d) => <Box key={d} component="span" sx={{ width: d / 1.5, height: d / 1.5, borderRadius: '50%', bgcolor: color, opacity: d / 8 }} />)}</Box> }
  if (shape === 'size') { return <Box component="span" sx={{ display: 'inline-flex', alignItems: 'flex-end', gap: '2px', flex: 'none' }}>{[5, 8, 11].map((d) => <Box key={d} component="span" sx={{ width: d, height: d, borderRadius: '50%', bgcolor: roleColour('text.disabled') }} />)}</Box> }
  return <Box component="span" sx={{ display: 'inline-block', width: size, height: size, borderRadius: '50%', bgcolor: color, flex: 'none' }} />
}

export const SectionTitle = ({ children }: { children: React.ReactNode }) => (
  <Typography variant="overline" component="h3" sx={{ display: 'block', color: 'text.secondary', lineHeight: 1.6, mt: 1.5, mb: 0.5 }}>{children}</Typography>
)

export const FieldRow = ({ field }: { field: ResolvedField }) => (
  <Box sx={{ display: 'grid', gridTemplateColumns: '40% 1fr', gap: 1, py: 0.25, alignItems: 'baseline' }}>
    <Tooltip title={field.basis === 'inferred' ? `${field.key}: meaning inferred by the viewer` : field.key} placement="left">
      <Typography variant="body2" sx={{ color: 'text.secondary', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{field.label}{field.unit ? `, ${field.unit}` : ''}</Typography>
    </Tooltip>
    <Box sx={{ display: 'flex', gap: 0.5, alignItems: 'baseline', minWidth: 0, flexWrap: 'wrap' }}>
      <Typography variant="body2" sx={{ wordBreak: 'break-word' }}>{field.display}</Typography>
      {field.sets?.map((channel) => <Chip key={channel} label={`sets ${channel}`} size="small" variant="outlined" sx={{ height: 18, fontSize: 11, color: 'text.secondary' }} />)}
    </Box>
  </Box>
)

export const VisuallyHidden = ({ children, ...rest }: { children: React.ReactNode } & React.HTMLAttributes<HTMLSpanElement>) => (
  <span {...rest} style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' }}>{children}</span>
)
