import React from 'react'
import { Box, Button, IconButton, Slider, ToggleButton, ToggleButtonGroup, Tooltip, Typography } from '@mui/material'
import VisibilityIcon from '@mui/icons-material/Visibility'
import VisibilityOffIcon from '@mui/icons-material/VisibilityOff'
import HomeIcon from '@mui/icons-material/Home'
import LockIcon from '@mui/icons-material/Lock'
import { Viewer } from '../../app/Viewer'
import { useStore } from '../hooks/useStore'
import { LayerRow } from '../../viewmodel/Layers'
import { SectionTitle, SwatchDot } from './parts'

const BANDS: Array<{ band: LayerRow['band'], title: string, note?: React.ReactNode }> = [
  { band: 'data', title: 'Data', note: 'alt-click the eye to solo' },
  { band: 'derived', title: 'Derived' },
  { band: 'foundation', title: 'Foundation', note: <><LockIcon sx={{ fontSize: 12, verticalAlign: '-2px' }} /> not clickable</> },
]

const Row = ({ viewer, row }: { viewer: Viewer, row: LayerRow }) => {
  const toggle = (event: React.MouseEvent): void => {
    if (event.altKey && row.soloable) { viewer.layers.solo(row.id); return }
    viewer.layers.setVisible(row.id, !row.visible)
  }
  return (
    <Box sx={{ pl: row.depth * 2.5 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minHeight: 28, opacity: row.shown ? 1 : 0.5 }}>
        <Tooltip title={row.soloable ? 'Show or hide; alt-click to solo' : 'Show or hide'}>
          <IconButton size="small" aria-label={`${row.visible ? 'Hide' : 'Show'} ${row.label}`} aria-pressed={row.visible} onClick={toggle} sx={{ p: 0.25 }}>
            {row.visible ? <VisibilityIcon sx={{ fontSize: 16 }} /> : <VisibilityOffIcon sx={{ fontSize: 16 }} />}
          </IconButton>
        </Tooltip>
        {row.band === 'data' && <SwatchDot swatch={row.swatch} shape={row.links ? 'line' : 'dot'} size={10} />}
        <Typography variant="body2" sx={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={row.hint ? `${row.label} · ${row.hint}` : row.label}>
          {row.label}{row.hint && <Box component="span" sx={{ color: 'text.secondary', fontSize: 12 }}> {row.hint}</Box>}
        </Typography>
        {row.count !== undefined && <Typography variant="body2" sx={{ color: 'text.secondary', minWidth: 28, textAlign: 'right' }}>{row.count}</Typography>}
        {row.soloable && (
          <Button size="small" variant={row.soloed ? 'contained' : 'text'} aria-pressed={row.soloed} aria-label={`${row.soloed ? 'End solo of' : 'Solo'} ${row.label}`} onClick={() => viewer.layers.solo(row.id)} sx={{ minWidth: 0, px: 0.75, py: 0, fontSize: 11, lineHeight: 1.6 }}>Solo</Button>
        )}
        {row.opacity !== undefined && (
          <Slider size="small" value={row.opacity} min={0} max={1} step={0.05} disabled={!row.visible} onChange={(_e, value) => viewer.layers.setOpacity(row.id, value as number)} sx={{ width: 64, mx: 1 }} aria-label={`Opacity of ${row.label}`} />
        )}
      </Box>
      {row.filter && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, pl: 3.5, pr: 1 }}>
          <Typography variant="caption" sx={{ color: 'text.secondary', whiteSpace: 'nowrap' }}>{row.filter.label} {row.filter.value.toFixed(1)}</Typography>
          <Slider size="small" value={row.filter.value} min={row.filter.domain[0]} max={row.filter.domain[1]} step={row.filter.step ?? 0.1}
            onChange={(_e, value) => viewer.layers.setMinimum(row.id, value as number)} sx={{ flex: 1 }} aria-label={`${row.label}: ${row.filter.label}`} />
        </Box>
      )}
    </Box>
  )
}

/**
 * LayersView
 *
 * @description The Layers tab: the view switch and home, then the data, derived and foundation bands with show and
 *              hide, solo, filters and opacity. Every row is reachable by keyboard; alt-click is a shortcut for Solo.
 */

const LayersView = ({ viewer }: { viewer: Viewer }) => {

  const views = useStore(viewer.views)
  useStore(viewer.layers.store)
  useStore(viewer.counts)
  useStore(viewer.semantics)
  const rows = viewer.inspector.layers()
  const changed = viewer.layers.changed()

  return (
    <Box className="eg-layers">
      {views.options.length > 0 && (
        <>
          <SectionTitle>View</SectionTitle>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <ToggleButtonGroup size="small" exclusive value={views.current ?? null} onChange={(_e, id) => { if (id) { viewer.chooseView(id) } }} aria-label="View">
              {views.options.map((option) => <ToggleButton key={option.id} value={option.id} sx={{ py: 0.25, px: 1.25, textTransform: 'none' }}>{option.label}</ToggleButton>)}
            </ToggleButtonGroup>
            <Box sx={{ flex: 1 }} />
            <Button size="small" startIcon={<HomeIcon sx={{ fontSize: 16 }} />} onClick={() => viewer.home()} sx={{ textTransform: 'none' }}>Home</Button>
          </Box>
        </>
      )}
      {BANDS.map(({ band, title, note }) => {
        const inBand = rows.filter((row) => row.band === band)
        if (!inBand.length) { return null }
        return (
          <Box key={band}>
            <Box sx={{ display: 'flex', alignItems: 'baseline' }}>
              <SectionTitle>{title}</SectionTitle>
              <Box sx={{ flex: 1 }} />
              {note && <Typography variant="caption" sx={{ color: 'text.secondary' }}>{note}</Typography>}
            </Box>
            {inBand.map((row) => <Row key={row.id} viewer={viewer} row={row} />)}
          </Box>
        )
      })}
      {changed > 0 && (
        <Button size="small" variant="outlined" onClick={() => viewer.layers.reset()} sx={{ mt: 1.5, textTransform: 'none' }}>Reset layers ({changed} changed)</Button>
      )}
    </Box>
  )
}

export default LayersView
