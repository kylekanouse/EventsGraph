import React from 'react'
import { Box, Button, Link, Typography } from '@mui/material'
import { Viewer } from '../../app/Viewer'
import { EntityDetails } from '../../viewmodel/EntityDetails'
import { formatValue, plural, relativeTime } from '../../viewmodel/format'
import { FieldRow, SectionTitle } from './parts'
import ActionMenu from './ActionMenu'
import SourceDetails from './SourceDetails'

const CONNECTIONS: number = 8

export const ActivitySummary = ({ details }: { details: EntityDetails }) => {
  const kinds = Object.entries(details.activity.counts)
  // Activities of a kind whose outcome is an error are already counted above; the total adds news only when others failed.
  const failing = new Set(details.activity.errorKinds)
  const errorKinds = kinds.filter(([kind]) => failing.has(kind)).reduce((sum, [, count]) => sum + count, 0)
  if (!kinds.length) { return <Typography variant="body2" sx={{ color: 'text.secondary' }}>No activity in the last 60 s</Typography> }
  return (
    <Box>
      {kinds.map(([kind, count]) => (
        <Typography key={kind} variant="body2" sx={{ color: failing.has(kind) ? 'error.main' : undefined }}>
          {details.activity.labels?.[kind] ?? kind}: {count}{details.activity.means[kind] !== undefined ? ` · mean magnitude ${formatValue(details.activity.means[kind])}` : ''}
        </Typography>
      ))}
      {details.activity.fields.map((field) => (
        <Typography key={field.key} variant="body2"><Box component="span" sx={{ color: 'text.secondary' }}>Mean {field.label}{field.unit ? `, ${field.unit}` : ''}:</Box> {field.display}</Typography>
      ))}
      {details.activity.errors60s > errorKinds && <Typography variant="body2" sx={{ color: 'error.main' }}>{plural(details.activity.errors60s, 'error')} in all</Typography>}
    </Box>
  )
}

/**
 * SelectionView
 *
 * @description The selected entity at a glance: key fields and what they set, its other fields, its connections and
 *              its activity in the last minute.
 */

const SelectionView = ({ viewer, details, now }: { viewer: Viewer, details: EntityDetails, now: number }) => {

  if (details.removed) {
    const previous = viewer.selection.state.previous.at(-1)
    return (
      <Box>
        <Typography variant="body2">{details.header.title} was removed from the scene.</Typography>
        {previous && <Button size="small" sx={{ mt: 1 }} onClick={() => viewer.selection.select(previous)}>Back to {viewer.inspector.title(previous)}</Button>}
      </Box>
    )
  }

  return (
    <Box>
      {details.summary.map((field) => <FieldRow key={field.key} field={field} />)}
      <ActionMenu viewer={viewer} actions={details.actions} entity={details.ref} />
      {__ENABLE_ASSISTANT__ && viewer.assistant && <Button size="small" sx={{ mt: 0.5 }} onClick={() => viewer.assistant?.open(viewer.assistant.presets().find((preset) => preset.id === 'explain'))}>Explain</Button>}
      {details.description && <Typography variant="body2" sx={{ mt: 1, color: 'text.secondary', whiteSpace: 'pre-wrap' }}>{details.description}</Typography>}
      {details.fields.length > 0 && (
        <>
          <SectionTitle>Fields</SectionTitle>
          {details.fields.map((field) => <FieldRow key={field.key} field={field} />)}
        </>
      )}
      {details.withheld ? <Typography variant="body2" sx={{ color: 'text.secondary' }}>{plural(details.withheld, 'declared field')} withheld by this server's field policy</Typography> : null}
      {details.connections.length > 0 && (
        <>
          <SectionTitle>Connections ({details.connections.length})</SectionTitle>
          {details.connections.slice(0, CONNECTIONS).map((c, i) => (
            <Box key={i} sx={{ display: 'flex', gap: 1, alignItems: 'baseline' }}>
              <Typography variant="body2" sx={{ color: 'text.secondary', minWidth: 72 }}>{c.phrase}</Typography>
              <Link component="button" variant="body2" onClick={() => viewer.selection.select(c.ref, { details: viewer.selection.state.details })} sx={{ textAlign: 'left' }}>{c.title}</Link>
              {c.requests60s > 0 && <Typography variant="body2" sx={{ color: 'text.secondary', ml: 'auto' }}>{c.requests60s}/min</Typography>}
            </Box>
          ))}
          {details.connections.length > CONNECTIONS && <Typography variant="body2" sx={{ color: 'text.secondary' }}>and {details.connections.length - CONNECTIONS} more in Details</Typography>}
        </>
      )}
      <SectionTitle>Activity (last 60 s)</SectionTitle>
      <ActivitySummary details={details} />
      <SourceDetails viewer={viewer} entity={details.ref} />
      {details.header.updated && (
        <Typography variant="caption" component="p" sx={{ color: 'text.secondary', mt: 1.5 }}>
          {details.header.updated.basis === 'source' ? 'Updated at the source' : 'Received'} {relativeTime(details.header.updated.at, now)}
        </Typography>
      )}
    </Box>
  )
}

export default SelectionView
