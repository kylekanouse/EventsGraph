import React from 'react'
import { Box, IconButton, ToggleButton, ToggleButtonGroup, Tooltip, Typography } from '@mui/material'
import HomeIcon from '@mui/icons-material/Home'
import LockIcon from '@mui/icons-material/Lock'
import LockOpenIcon from '@mui/icons-material/LockOpen'
import { Viewer } from '../../app/Viewer'
import { useStore } from '../hooks/useStore'
import { AxisKey } from '../../viewmodel/views'

const SCALE_HEIGHT = 170

const Compass = ({ bearing }: { bearing: number }) => (
  <Box role="img" aria-label={`North is ${bearing} degrees clockwise from up`} sx={{ width: 44, height: 56, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
    <Box sx={{ transform: `rotate(${bearing}deg)`, width: 44, height: 56, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      <Typography variant="caption" sx={{ lineHeight: 1, fontWeight: 600 }}>N</Typography>
      <svg width="40" height="40" viewBox="-20 -20 40 40" aria-hidden="true">
        <circle r="18" fill="rgba(21,23,28,0.85)" stroke="#30363d" />
        <path d="M0,-14 L5,0 L-5,0 Z" fill="#f85149" />
        <path d="M0,14 L5,0 L-5,0 Z" fill="#8b949e" />
      </svg>
    </Box>
  </Box>
)

const Scale = ({ scale }: { scale: AxisKey }) => (
  <Box role="img" aria-label={`${scale.label} key: ${scale.ticks.map((tick) => tick.label).join(', ')}`} sx={{ position: 'relative', height: SCALE_HEIGHT + 24, width: 76 }}>
    <Typography variant="caption" sx={{ color: 'text.secondary', position: 'absolute', top: 0, left: 0 }}>{scale.label}</Typography>
    <Box sx={{ position: 'absolute', top: 20, left: 4, height: SCALE_HEIGHT, borderLeft: '1px solid #8b949e' }} />
    {scale.ticks.map((tick) => (
      <Box key={tick.label} sx={{ position: 'absolute', top: 20 + tick.at * SCALE_HEIGHT - 8, left: 4, display: 'flex', alignItems: 'center', gap: 0.5 }}>
        <Box sx={{ width: 6, borderTop: '1px solid #8b949e' }} />
        <Typography variant="caption" sx={{ lineHeight: 1, fontSize: 11 }}>{tick.label}</Typography>
      </Box>
    ))}
  </Box>
)

/**
 * SceneKeys
 *
 * @description Keys over the scene for the current view: a quick view switch, home and the camera lock, a compass where north means
 *              something, and a key to the axis the view maps below its surface.
 */

const SceneKeys = ({ viewer }: { viewer: Viewer }) => {

  const views = useStore(viewer.views)
  const bearing = useStore(viewer.bearing)

  if (!views.options.length) { return null }

  return (
    <Box className="eg-scene-keys" sx={{ display: 'flex', alignItems: 'flex-end', gap: 2 }}>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, alignItems: 'flex-start' }}>
        {views.compass && bearing !== undefined && <Compass bearing={bearing} />}
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, bgcolor: 'rgba(21,23,28,0.85)', borderRadius: 1 }}>
          {views.options.length > 1 && (
            <ToggleButtonGroup size="small" exclusive value={views.current ?? null} onChange={(_e, id) => { if (id) { viewer.chooseView(id) } }} aria-label="View">
              {views.options.map((option) => <ToggleButton key={option.id} value={option.id} sx={{ py: 0, px: 1, textTransform: 'none', fontSize: 12 }}>{option.label}</ToggleButton>)}
            </ToggleButtonGroup>
          )}
          <Tooltip title="Home"><IconButton size="small" aria-label="Home" onClick={() => viewer.home()}><HomeIcon sx={{ fontSize: 18 }} /></IconButton></Tooltip>
          {views.locked !== undefined && (
            <Tooltip title={views.locked ? 'Camera locked to orbit: click to fly' : 'Flying: click to lock the camera to orbit'}>
              <IconButton size="small" aria-label="Lock camera" aria-pressed={views.locked} onClick={() => viewer.setLocked(!views.locked)} color={views.locked ? 'primary' : 'default'}>
                {views.locked ? <LockIcon sx={{ fontSize: 18 }} /> : <LockOpenIcon sx={{ fontSize: 18 }} />}
              </IconButton>
            </Tooltip>
          )}
        </Box>
      </Box>
      {views.scale && <Scale scale={views.scale} />}
    </Box>
  )
}

export default SceneKeys
