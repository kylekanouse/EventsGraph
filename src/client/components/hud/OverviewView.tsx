import React from 'react'
import { Box, Link, Typography } from '@mui/material'
import { Viewer } from '../../app/Viewer'
import { useStore } from '../hooks/useStore'
import { plural } from '../../viewmodel/format'
import Legend from './Legend'
import { SectionTitle } from './parts'

/**
 * OverviewView
 *
 * @description The panel when nothing is selected: the feed, error rate, the worst entities, and the legend with the
 *              kind filter.
 */

const OverviewView = ({ viewer }: { viewer: Viewer }) => {

  useStore(viewer.counts)
  useStore(viewer.filter.store)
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
      {overview.worst.length > 0 && (
        <>
          <SectionTitle>Most errors (last 60 s)</SectionTitle>
          {overview.worst.map((entry) => (
            <Box key={entry.title} sx={{ display: 'flex', justifyContent: 'space-between' }}>
              <Link component="button" variant="body2" onClick={() => viewer.selection.select(entry.ref)}>{entry.title}</Link>
              <Typography variant="body2" sx={{ color: 'error.main' }}>{entry.errors60s}</Typography>
            </Box>
          ))}
        </>
      )}
      <Legend sections={viewer.inspector.legend()} filter={viewer.filter} />
    </Box>
  )
}

export default OverviewView
