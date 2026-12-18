import React, { useEffect, useState } from 'react'
import { Box, Paper, Typography } from '@mui/material'
import { Viewer } from '../../app/Viewer'
import { useStore } from '../hooks/useStore'
import { sameRef } from '../../viewmodel/refs'
import { SwatchDot } from './parts'

const SHOW_DELAY_MS = 350

/**
 * HoverCard
 *
 * @description A short summary of what the pointer is over, beside the pointer (or the reticle while the pointer is
 *              locked), after a short delay.
 */

const HoverCard = ({ viewer }: { viewer: Viewer }) => {

  const { hovered, selected } = useStore(viewer.selection.store)
  useStore(viewer.counts)
  const [shown, setShown] = useState(false)
  const [at, setAt] = useState({ x: 0, y: 0 })

  useEffect(() => {
    const move = (e: MouseEvent): void => setAt({ x: e.clientX, y: e.clientY })
    document.addEventListener('mousemove', move)
    return () => document.removeEventListener('mousemove', move)
  }, [])

  useEffect(() => {
    setShown(false)
    if (!hovered) { return }
    const timer = setTimeout(() => setShown(true), SHOW_DELAY_MS)
    return () => clearTimeout(timer)
  }, [hovered])

  if (!hovered || !shown || sameRef(hovered, selected)) { return null }
  const summary = viewer.inspector.hover(hovered)
  if (!summary) { return null }

  const locked = !!document.pointerLockElement, gaze = locked ? viewer.gaze() : undefined
  const x = locked ? gaze?.x ?? window.innerWidth / 2 : at.x, y = locked ? gaze?.y ?? window.innerHeight / 2 : at.y

  return (
    <Paper className="eg-hover-card" elevation={8} sx={{ position: 'fixed', left: Math.min(x + 18, window.innerWidth - 260), top: Math.min(y + 18, window.innerHeight - 140), width: 240, p: 1.25, pointerEvents: 'none', zIndex: 3 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        {summary.header.swatch && <SwatchDot swatch={summary.header.swatch} />}
        <Typography variant="body2" sx={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{summary.header.title}</Typography>
      </Box>
      {summary.header.kindLabel && <Typography variant="caption" sx={{ color: 'text.secondary' }}>{summary.header.kindLabel}</Typography>}
      {summary.values.map((field) => (
        <Typography key={field.key} variant="body2"><Box component="span" sx={{ color: 'text.secondary' }}>{field.label}:</Box> {field.display}</Typography>
      ))}
      {summary.errors60s > 0 && <Typography variant="body2" sx={{ color: 'error.main' }}>{summary.errors60s} errors in the last minute</Typography>}
      {summary.asks.length > 0 && <Typography variant="caption" sx={{ display: 'block', mt: 0.5 }}>Ask: {summary.asks.join(' · ')}</Typography>}
      <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mt: 0.5 }}>Click to select · double-click for details</Typography>
    </Paper>
  )
}

export default HoverCard
