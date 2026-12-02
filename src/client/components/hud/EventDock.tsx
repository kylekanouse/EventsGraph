import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Box, Button, IconButton, ToggleButton, Tooltip, Typography } from '@mui/material'
import ExpandLessIcon from '@mui/icons-material/ExpandLess'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import PauseIcon from '@mui/icons-material/Pause'
import PlayArrowIcon from '@mui/icons-material/PlayArrow'
import { Viewer } from '../../app/Viewer'
import { useStore } from '../hooks/useStore'
import { LogEntry } from '../../viewmodel/EventLog'
import { EntityRef } from '../../viewmodel/refs'
import { clockTime } from '../../viewmodel/format'
import { describeEntry } from './DetailsView'
import { VisuallyHidden } from './parts'

const ROW = 24, HEIGHT = 200

const refOf = (entry: LogEntry): EntityRef => {
  if (entry.type !== 'activity') { return { node: entry.node } }
  const a = entry.activity
  return a.node !== undefined ? { node: a.node } : { link: { source: a.source as string, target: a.target as string } }
}

/**
 * EventDock
 *
 * @description The event log along the bottom: activities and graph changes, newest first, with an errors-only
 *              filter and pause. An onset is marked ↓ and its recovery ↑ with the onset's time; a major occurrence
 *              still waiting can be acknowledged on its row. Only visible rows are in the DOM.
 */

const EventDock = ({ viewer, open, onOpen, errorsOnly, onErrorsOnly }: { viewer: Viewer, open: boolean, onOpen: (open: boolean) => void, errorsOnly: boolean, onErrorsOnly: (on: boolean) => void }) => {

  const log = useStore(viewer.log.store)
  const waiting = useStore(viewer.acknowledgement.store)
  const [scrollTop, setScrollTop] = useState(0)
  const [announce, setAnnounce] = useState('')
  const lastError = useRef(0)

  const rows = useMemo(() => {
    const all = [...log.entries].reverse()
    return errorsOnly ? all.filter((e) => e.type === 'activity' && e.error) : all
  }, [log.version, errorsOnly, waiting.version])

  useEffect(() => {
    const newest = log.entries.findLast((e) => e.type === 'activity' && e.error)
    if (newest && newest.n !== lastError.current) {
      lastError.current = newest.n
      setAnnounce(`Error: ${describeEntry(newest, (id) => viewer.inspector.title({ node: id }))}`)
    }
  }, [log.version])

  const first = Math.max(0, Math.floor(scrollTop / ROW) - 2)
  const visible = rows.slice(first, first + Math.ceil(HEIGHT / ROW) + 4)
  const title = (id: string): string => viewer.inspector.title({ node: id })
  const semantics = viewer.semantics.get()

  // An onset falls and its recovery rises, as their cues do; a recovery names the onset it answers.
  const cueOf = (entry: LogEntry, index: number): { arrow: string, answers?: number, waiting: boolean } => {
    if (entry.type !== 'activity') { return { arrow: '', waiting: false } }
    const reading = semantics.occurrenceOf(entry.activity)
    const arrow = reading.direction === 'onset' ? '↓ ' : reading.direction === 'recovery' ? '↑ ' : ''
    const onset = reading.direction === 'recovery' && reading.pairs
      ? rows.slice(index + 1).find((older) => older.type === 'activity' && older.activity.kind === reading.pairs && older.activity.node === entry.activity.node)
      : undefined
    return { arrow, ...(onset ? { answers: onset.at } : {}), waiting: reading.salience === 'major' && viewer.acknowledgement.isWaiting(entry.activity.id) }
  }

  return (
    <Box className="eg-event-dock" sx={{ bgcolor: 'background.paper', borderTop: 1, borderColor: 'divider' }}>
      <VisuallyHidden aria-live="polite">{announce}</VisuallyHidden>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 1.5, height: 32 }}>
        <IconButton size="small" aria-label={open ? 'Collapse events' : 'Expand events'} onClick={() => onOpen(!open)}>{open ? <ExpandMoreIcon fontSize="small" /> : <ExpandLessIcon fontSize="small" />}</IconButton>
        <Typography variant="body2" sx={{ fontWeight: 600 }}>Events</Typography>
        <Typography variant="body2" sx={{ color: 'text.secondary' }}>{log.total.toLocaleString()} · {log.errors60s} errors in the last minute</Typography>
        <Box sx={{ flex: 1 }} />
        {open && (
          <>
            <ToggleButton size="small" value="errors" selected={errorsOnly} onChange={() => onErrorsOnly(!errorsOnly)} sx={{ py: 0, px: 1, height: 24 }}>Errors only</ToggleButton>
            <Tooltip title={log.paused ? 'Resume' : 'Pause'}>
              <Button size="small" startIcon={log.paused ? <PlayArrowIcon /> : <PauseIcon />} onClick={() => viewer.log.pause(!log.paused)}>
                {log.paused ? `${log.unseen} new` : 'Pause'}
              </Button>
            </Tooltip>
          </>
        )}
      </Box>
      {open && (
        <Box role="log" sx={{ height: HEIGHT, overflowY: 'auto', position: 'relative' }} onScroll={(e) => setScrollTop((e.target as HTMLElement).scrollTop)}>
          {rows.length === 0 && <Typography variant="body2" sx={{ color: 'text.secondary', p: 1.5 }}>{errorsOnly ? 'No errors yet' : 'No events yet'}</Typography>}
          <Box sx={{ height: rows.length * ROW, position: 'relative' }}>
            {visible.map((entry, i) => {
              const error = entry.type === 'activity' && entry.error
              const cue = cueOf(entry, first + i)
              return (
                <Box key={entry.n} onClick={() => viewer.selection.select(refOf(entry))} sx={{ position: 'absolute', top: (first + i) * ROW, left: 0, right: 0, height: ROW, display: 'flex', alignItems: 'center', gap: 1.5, px: 1.5, cursor: 'pointer', fontSize: 12, fontFamily: 'monospace', color: error ? 'error.main' : 'text.primary', '&:hover': { bgcolor: 'action.hover' }, whiteSpace: 'nowrap', overflow: 'hidden' }}>
                  <span style={{ opacity: 0.7 }}>{clockTime(entry.at)}</span>
                  <span>{error ? '◆ ' : ''}{cue.arrow}{describeEntry(entry, title, semantics)}{cue.answers !== undefined ? ` (answers ${clockTime(cue.answers)})` : ''}</span>
                  {cue.waiting && entry.type === 'activity' && (
                    <Button size="small" color="error" sx={{ py: 0, minWidth: 0, fontSize: 11 }} onClick={(e) => { e.stopPropagation(); viewer.acknowledgement.acknowledge(entry.activity.id) }} aria-label="Acknowledge">
                      ● Acknowledge
                    </Button>
                  )}
                </Box>
              )
            })}
          </Box>
        </Box>
      )}
    </Box>
  )
}

export default EventDock
