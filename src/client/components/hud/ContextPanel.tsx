import React, { useEffect, useRef, useState } from 'react'
import { Box, Button, IconButton, Tab, Tabs, Tooltip, Typography } from '@mui/material'
import CloseIcon from '@mui/icons-material/Close'
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft'
import ChevronRightIcon from '@mui/icons-material/ChevronRight'
import { Viewer } from '../../app/Viewer'
import { useStore } from '../hooks/useStore'
import { EntityDetails } from '../../viewmodel/EntityDetails'
import { sameRef } from '../../viewmodel/refs'
import OverviewView from './OverviewView'
import LayersView from './LayersView'
import SelectionView from './SelectionView'
import DetailsView from './DetailsView'
import { SwatchDot } from './parts'
import { HEALTH_LOOK } from '../../viewmodel/Semantics'
import { healthSwatch } from '../../viewmodel/legend'

const WIDTH = 340, WIDE = 600

/**
 * ContextPanel
 *
 * @description The right-hand panel: an overview of the scene, the layers and views, and the selected entity, with
 *              the full details view, wider, on request. Every credit owed by what is on show sits at its foot.
 */

const ContextPanel = ({ viewer }: { viewer: Viewer }) => {

  const selection = useStore(viewer.selection.store)
  useStore(viewer.counts)
  useStore(viewer.log.store)
  useStore(viewer.semantics)
  const filter = useStore(viewer.filter.store)
  const [tab, setTab] = useState<'overview' | 'layers' | 'selection'>('overview')
  const credits = useStore(viewer.credits)
  const last = useRef<EntityDetails | undefined>(undefined)

  useEffect(() => { setTab((current) => selection.selected ? 'selection' : current === 'selection' ? 'overview' : current) }, [selection.selected])

  const ref = selection.selected
  const details = ref ? viewer.inspector.details(ref, last.current && sameRef(last.current.ref, ref) ? last.current : undefined) : undefined
  last.current = details && !details.removed ? details : last.current
  const wide = selection.details && !!details
  const isolated = !!ref && sameRef(filter.isolate, ref)

  return (
    <Box className="eg-context-panel" role="complementary" aria-label="Context" sx={{ width: wide ? WIDE : WIDTH, maxWidth: 'calc(100vw - 80px)', maxHeight: '100%', display: 'flex', flexDirection: 'column', bgcolor: 'background.paper', borderLeft: 1, borderBottom: 1, borderColor: 'divider', borderBottomLeftRadius: 8, transition: 'width .2s ease' }}>
      <Tabs value={tab === 'selection' && !ref ? 'overview' : tab} onChange={(_e, value) => setTab(value)} variant="fullWidth" sx={{ minHeight: 36, borderBottom: 1, borderColor: 'divider', '& .MuiTab-root': { minHeight: 36, py: 0 } }}>
        <Tab value="overview" label="Overview" />
        <Tab value="layers" label="Layers" />
        <Tab value="selection" label="Selection" disabled={!ref} />
      </Tabs>
      <Box sx={{ overflowY: 'auto', p: 2, pt: 1.5, flex: 1, minHeight: 0 }}>
        {(tab === 'overview' || (tab === 'selection' && !details)) && <OverviewView viewer={viewer} />}
        {tab === 'layers' && <LayersView viewer={viewer} />}
        {tab === 'selection' && details && (
          <>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
              {details.header.swatch && <SwatchDot swatch={details.header.swatch} size={14} />}
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography variant="subtitle1" component="h2" sx={{ fontWeight: 600, lineHeight: 1.3, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={details.header.title}>{details.header.title}</Typography>
                <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                  {details.header.health && HEALTH_LOOK[details.header.health].ring && (
                    <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, mr: 1, color: 'text.primary' }}>
                      <SwatchDot swatch={healthSwatch(details.header.health)} shape="ring" ring={HEALTH_LOOK[details.header.health].ring} size={9} />
                      {HEALTH_LOOK[details.header.health].label}
                    </Box>
                  )}
                  {[details.header.kindLabel, details.header.id !== details.header.title ? details.header.id : undefined].filter(Boolean).join(' · ')}
                </Typography>
              </Box>
              <Tooltip title="Previous (by title)"><IconButton size="small" aria-label="Previous" onClick={() => viewer.inspector.step(-1)}><ChevronLeftIcon fontSize="small" /></IconButton></Tooltip>
              <Tooltip title="Next (by title)"><IconButton size="small" aria-label="Next" onClick={() => viewer.inspector.step(1)}><ChevronRightIcon fontSize="small" /></IconButton></Tooltip>
              <Tooltip title="Close (Esc)"><IconButton size="small" aria-label="Close" onClick={() => viewer.selection.clear()}><CloseIcon fontSize="small" /></IconButton></Tooltip>
            </Box>
            {!details.removed && (
              <Box sx={{ display: 'flex', gap: 1, mb: 1 }}>
                <Button size="small" variant={selection.details ? 'contained' : 'outlined'} onClick={() => selection.details ? viewer.selection.closeDetails() : viewer.selection.openDetails()}>{selection.details ? 'Less' : 'Details'}</Button>
                <Button size="small" variant={isolated ? 'contained' : 'outlined'} onClick={() => viewer.filter.isolate(isolated ? undefined : ref)}>{isolated ? 'Show all' : 'Isolate'}</Button>
              </Box>
            )}
            {selection.details ? <DetailsView viewer={viewer} details={details} /> : <SelectionView viewer={viewer} details={details} now={Date.now()} />}
          </>
        )}
      </Box>
      {credits.length > 0 && (
        <Box className="eg-credits" component="footer" aria-label="Credits" sx={{ px: 2, py: 1, borderTop: 1, borderColor: 'divider' }}>
          <Typography variant="caption" component="div" sx={{ color: 'text.secondary', lineHeight: 1.5 }}>Credits: {credits.join(' · ')}</Typography>
        </Box>
      )}
    </Box>
  )
}

export default ContextPanel
