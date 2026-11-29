import React, { useState } from 'react'
import { Box, Button, Link, Typography } from '@mui/material'
import { Viewer } from '../../app/Viewer'
import { EntityDetails } from '../../viewmodel/EntityDetails'
import { LogEntry } from '../../viewmodel/EventLog'
import { clockTime, formatValue } from '../../viewmodel/format'
import { ActivitySummary } from './SelectionView'
import { FieldRow, SectionTitle } from './parts'
import ActionMenu from './ActionMenu'

const describeEntry = (entry: LogEntry, title: (id: string) => string): string => {
  switch (entry.type) {
    case 'activity': {
      const a = entry.activity
      const where = a.node !== undefined ? title(a.node) : `${title(a.source as string)} → ${title(a.target as string)}`
      return `${a.kind} ${where}${a.label ? ` · ${a.label}` : ''}${a.magnitude !== undefined ? ` · ${formatValue(a.magnitude)}` : ''}`
    }
    case 'added': return `added ${entry.label ?? entry.node}`
    case 'removed': return `removed ${entry.label ?? entry.node}`
    case 'changed': return entry.changes.map((c) => `${c.key.replace(/^attrs\./, '')} ${formatValue(c.from)} → ${formatValue(c.to)}`).join(', ')
  }
}

/**
 * DetailsView
 *
 * @description The full record of one entity: every field, every connection, recent activity and field changes, and
 *              the record as received after the server's policies.
 */

const DetailsView = ({ viewer, details }: { viewer: Viewer, details: EntityDetails }) => {

  const [raw, setRaw] = useState(false)
  const title = (id: string): string => viewer.inspector.title({ node: id })

  if (details.removed) { return <Typography variant="body2">{details.header.title} was removed from the scene.</Typography> }

  return (
    <Box>
      <ActionMenu viewer={viewer} actions={details.actions} />
      <SectionTitle>Fields</SectionTitle>
      {[...details.summary, ...details.fields].map((field) => <FieldRow key={field.key} field={field} />)}
      {details.summary.length + details.fields.length === 0 && <Typography variant="body2" sx={{ color: 'text.secondary' }}>This source sends no fields for it</Typography>}
      {details.description && (
        <>
          <SectionTitle>Description</SectionTitle>
          <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>{details.description}</Typography>
        </>
      )}
      <SectionTitle>Connections ({details.connections.length})</SectionTitle>
      {details.connections.map((c, i) => (
        <Box key={i} sx={{ display: 'flex', gap: 1, alignItems: 'baseline' }}>
          <Typography variant="body2" sx={{ color: 'text.secondary', minWidth: 72 }}>{c.phrase}</Typography>
          <Link component="button" variant="body2" onClick={() => viewer.selection.select(c.ref, { details: true })}>{c.title}</Link>
          {c.requests60s > 0 && <Typography variant="body2" sx={{ color: 'text.secondary', ml: 'auto' }}>{c.requests60s}/min</Typography>}
        </Box>
      ))}
      <SectionTitle>Activity (last 60 s)</SectionTitle>
      <ActivitySummary details={details} />
      {details.activity.recent.length > 0 && (
        <>
          <SectionTitle>Recent</SectionTitle>
          {details.activity.recent.map((entry) => (
            <Box key={entry.n} sx={{ display: 'flex', gap: 1, fontFamily: 'monospace', fontSize: 12, color: entry.type === 'activity' && entry.error ? 'error.main' : 'text.primary' }}>
              <span style={{ opacity: 0.7 }}>{clockTime(entry.at)}</span>
              <span>{describeEntry(entry, title)}</span>
            </Box>
          ))}
        </>
      )}
      <SectionTitle>Record</SectionTitle>
      <Button size="small" onClick={() => setRaw(!raw)}>{raw ? 'Hide' : 'Show'} the record as received</Button>
      {raw && (
        <Box component="pre" sx={{ fontSize: 12, bgcolor: 'background.default', p: 1, borderRadius: 1, overflow: 'auto', maxHeight: 300 }}>
          {JSON.stringify(details.record, null, 2)}
        </Box>
      )}
      {details.header.source && (
        <Typography variant="caption" component="p" sx={{ color: 'text.secondary', mt: 1.5 }}>
          From {details.header.source.oracle} › {details.header.source.context} · id {details.header.id}
        </Typography>
      )}
    </Box>
  )
}

export { describeEntry }
export default DetailsView
