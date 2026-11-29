import React from 'react'
import { Box, Link, Typography } from '@mui/material'
import { Viewer } from '../../app/Viewer'
import { useStore } from '../hooks/useStore'
import { plural } from '../../viewmodel/format'
import Legend from './Legend'
import { SectionTitle, SwatchDot } from './parts'
import { HEALTH_LOOK } from '../../viewmodel/Semantics'

/**
 * OverviewView
 *
 * @description The panel when nothing is selected: the feed, error rate, the worst entities, and the legend with the
 *              kind filter.
 */

const OverviewView = ({ viewer }: { viewer: Viewer }) => {

  useStore(viewer.counts)
  const { hiddenKinds } = useStore(viewer.filter.store)
  useStore(viewer.semantics)
  const log = useStore(viewer.log.store)
  const status = useStore(viewer.status.store)
  const overview = viewer.inspector.overview()
  const credits = useStore(viewer.credits)

  if (status.phase === 'idle') {
    return <Typography variant="body2" sx={{ color: 'text.secondary' }}>Pick a source and context in the panel on the left to load a graph.</Typography>
  }

  return (
    <Box>
      <Typography variant="body2">{plural(overview.nodes, 'node')}, {log.errors60s ? `${plural(log.errors60s, 'error')} in the last minute` : 'no errors in the last minute'}</Typography>
      {overview.worst.length > 0 && (
        <>
          <SectionTitle>Needs attention</SectionTitle>
          {overview.worst.map((entry) => {
            const look = entry.health ? HEALTH_LOOK[entry.health] : undefined
            return (
              <Box key={entry.title} sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                {look?.ring ? <SwatchDot swatch={look.color} shape="ring" ring={look.ring} size={10} /> : <Box sx={{ width: 12 }} />}
                <Link component="button" variant="body2" onClick={() => viewer.selection.select(entry.ref)} sx={{ flex: 1, textAlign: 'left' }}>{entry.title}</Link>
                {look?.ring && <Typography variant="body2" sx={{ color: 'text.secondary' }}>{look.label}</Typography>}
                {entry.errors60s > 0 && <Typography variant="body2" sx={{ color: 'error.main' }}>{entry.errors60s} errors</Typography>}
              </Box>
            )
          })}
        </>
      )}
      <Legend sections={viewer.inspector.legend()} filter={viewer.filter} hidden={hiddenKinds} />
      {credits.length > 0 && (
        <>
          <SectionTitle>Credits</SectionTitle>
          {credits.map((line) => <Typography key={line} variant="caption" component="div" sx={{ color: 'text.secondary' }}>{line}</Typography>)}
        </>
      )}
    </Box>
  )
}

export default OverviewView
