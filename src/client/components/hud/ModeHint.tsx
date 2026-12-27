import React from 'react'
import { Box } from '@mui/material'
import { Viewer } from '../../app/Viewer'
import { useStore } from '../hooks/useStore'

/**
 * ModeHint
 *
 * @description One line over the scene saying what the mouse acts on, the scene or the panels, and how to change it.
 */

const ModeHint = ({ viewer }: { viewer: Viewer }) => {

  const mode = useStore(viewer.mode)
  const movement = useStore(viewer.movement)

  return (
    <Box className="eg-mode-hint" role="status" sx={{ px: 1.5, py: 0.5, borderRadius: 1, bgcolor: 'rgba(21,23,28,0.85)', color: 'text.primary', fontSize: 13, textAlign: 'center' }}>
      {mode === 'hud' ? 'Click the scene to look around' : `Esc: use the panels · ${movement}`}
    </Box>
  )
}

export default ModeHint
