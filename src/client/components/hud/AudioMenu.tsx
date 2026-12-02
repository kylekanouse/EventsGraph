import React, { useState } from 'react'
import { Box, Chip, FormControlLabel, IconButton, Popover, Slider, Switch, Tooltip, Typography } from '@mui/material'
import VolumeUpIcon from '@mui/icons-material/VolumeUp'
import VolumeOffIcon from '@mui/icons-material/VolumeOff'
import { Viewer } from '../../app/Viewer'
import { useStore } from '../hooks/useStore'

/**
 * AudioMenu
 *
 * @description The viewer's sound controls in the status bar: mute, volume, major cues only and the background, with
 *              whether the browser has let audio start; and the major occurrences waiting to be acknowledged, newest
 *              first to select.
 */

const AudioMenu = ({ viewer }: { viewer: Viewer }) => {

  const audio = useStore(viewer.audio.store)
  const waiting = useStore(viewer.acknowledgement.store).waiting
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const newest = waiting[waiting.length - 1]

  return (
    <>
      {newest && (
        <Tooltip title={`${newest.label ?? newest.kind}: select to acknowledge; repeats until then`}>
          <Chip
            size="small" color="error" variant="outlined"
            label={`${waiting.length} major waiting`}
            onClick={() => { if (newest.node) { viewer.selection.select({ node: newest.node }, { details: true }) } else { viewer.acknowledgement.acknowledge(newest.id) } }}
            onDelete={() => viewer.acknowledgement.acknowledgeAll()}
            sx={{ height: 22 }}
          />
        </Tooltip>
      )}
      <Tooltip title={audio.running === 'suspended' ? 'Sound starts on your next click' : audio.muted ? 'Sound muted' : 'Sound'}>
        <IconButton size="small" aria-label="Sound controls" onClick={(e) => { viewer.resumeAudio(); setAnchor(e.currentTarget) }}>
          {audio.muted || audio.volume === 0 ? <VolumeOffIcon sx={{ fontSize: 18 }} /> : <VolumeUpIcon sx={{ fontSize: 18 }} />}
        </IconButton>
      </Tooltip>
      <Popover open={!!anchor} anchorEl={anchor} onClose={() => setAnchor(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}>
        <Box sx={{ p: 2, width: 260, display: 'flex', flexDirection: 'column', gap: 0.5 }}>
          <FormControlLabel control={<Switch size="small" checked={!audio.muted} onChange={(e) => viewer.audio.setMuted(!e.target.checked)} />} label="Sound" />
          <Box sx={{ px: 1 }}>
            <Slider size="small" aria-label="Volume" min={0} max={1} step={0.05} value={audio.volume} onChange={(_e, value) => viewer.audio.setVolume(value as number)} disabled={audio.muted} />
          </Box>
          <FormControlLabel control={<Switch size="small" checked={audio.majorOnly} onChange={(e) => viewer.audio.setMajorOnly(e.target.checked)} />} label="Major cues only" />
          <FormControlLabel control={<Switch size="small" checked={audio.background && !audio.majorOnly} disabled={audio.majorOnly} onChange={(e) => viewer.audio.setBackground(e.target.checked)} />} label="Background of routine activity" />
          <Typography variant="caption" sx={{ color: 'text.secondary' }}>
            {audio.running === 'running' ? 'Sound is running.' : audio.running === 'suspended' ? 'The browser holds sound until you click or press a key.' : 'Sound is not available.'}
            {' '}The legend lists every cue, with a play button.
          </Typography>
        </Box>
      </Popover>
    </>
  )
}

export default AudioMenu
