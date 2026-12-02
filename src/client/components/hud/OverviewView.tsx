import React from 'react'
import { Box, Link, Typography } from '@mui/material'
import { Viewer } from '../../app/Viewer'
import { useStore } from '../hooks/useStore'
import { plural } from '../../viewmodel/format'
import Legend from './Legend'
import SceneActions from './SceneActions'
import { SectionTitle, SwatchDot } from './parts'
import { HEALTH_LOOK } from '../../viewmodel/Semantics'
import { healthSwatch } from '../../viewmodel/legend'

/**
 * OverviewView
 *
 * @description The feed, error rate, the context's scene actions, the worst entities, and the legend, whose kind rows
 *              show and hide kinds.
 */

const OverviewView = ({ viewer }: { viewer: Viewer }) => {

  useStore(viewer.counts)
  const layers = useStore(viewer.layers.store)
  useStore(viewer.semantics)
  const log = useStore(viewer.log.store)
  const status = useStore(viewer.status.store)
  const overview = viewer.inspector.overview()

  if (status.phase === 'idle') {
    return <Typography variant="body2" sx={{ color: 'text.secondary' }}>Pick a source and context in the panel on the left to load a graph.</Typography>
  }

  return (
    <Box>
      <Typography variant="body2">{plural(overview.nodes, 'node')}, {log.errors60s ? `${plural(log.errors60s, 'error')} in the last minute` : 'no errors in the last minute'}</Typography>
      <SceneActions viewer={viewer} />
      {overview.worst.length > 0 && (
        <>
          <SectionTitle>Needs attention</SectionTitle>
          {overview.worst.map((entry) => {
            const look = entry.health ? HEALTH_LOOK[entry.health] : undefined
            return (
              <Box key={entry.title} sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                {look?.ring ? <SwatchDot swatch={entry.health && healthSwatch(entry.health)} shape="ring" ring={look.ring} size={10} /> : <Box sx={{ width: 12 }} />}
                <Link component="button" variant="body2" onClick={() => viewer.selection.select(entry.ref)} sx={{ flex: 1, textAlign: 'left' }}>{entry.title}</Link>
                {look?.ring && <Typography variant="body2" sx={{ color: 'text.secondary' }}>{look.label}</Typography>}
                {entry.errors60s > 0 && <Typography variant="body2" sx={{ color: 'error.main' }}>{entry.errors60s} errors</Typography>}
              </Box>
            )
          })}
        </>
      )}
      <Legend sections={viewer.inspector.legend()} layers={viewer.layers} state={layers} play={(cue) => viewer.playCue(cue)} />
    </Box>
  )
}

export default OverviewView
