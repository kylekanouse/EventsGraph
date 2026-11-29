import React, { useEffect } from 'react'
import { Box, CircularProgress, Link, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material'
import { DetailsDocument } from '../../../contract'
import { Viewer } from '../../app/Viewer'
import { useStore } from '../hooks/useStore'
import { EntityRef, refKey } from '../../viewmodel/refs'
import { formatValue } from '../../viewmodel/format'
import { SectionTitle } from './parts'

// A details document as the source sent it; every link was checked to be http(s) by the contract.
export const DetailsDocumentView = ({ viewer, document }: { viewer: Viewer, document: DetailsDocument }) => (
  <Box>
    {document.sections.map((section, i) => (
      <Box key={i} sx={{ mb: 1 }}>
        <Typography variant="body2" sx={{ fontWeight: 600, mt: 1 }}>{section.title}</Typography>
        {'fields' in section && section.fields.map((field, j) => (
          <Box key={j} sx={{ display: 'grid', gridTemplateColumns: '40% 1fr', gap: 1 }}>
            <Typography variant="body2" sx={{ color: 'text.secondary' }}>{field.label}{field.unit ? `, ${field.unit}` : ''}</Typography>
            <Typography variant="body2">{formatValue(field.value)}</Typography>
          </Box>
        ))}
        {'table' in section && (
          <Box sx={{ overflowX: 'auto' }}>
            <Table size="small">
              <TableHead><TableRow>{section.table.columns.map((column) => <TableCell key={column} sx={{ color: 'text.secondary', px: 0.5 }}>{column}</TableCell>)}</TableRow></TableHead>
              <TableBody>
                {section.table.rows.map((row, r) => <TableRow key={r}>{row.map((cell, c) => <TableCell key={c} sx={{ px: 0.5 }}>{formatValue(cell)}</TableCell>)}</TableRow>)}
              </TableBody>
            </Table>
          </Box>
        )}
        {'links' in section && section.links.map((link, j) => (
          <Box key={j}><Link component="button" variant="body2" onClick={() => viewer.navigate(link.url)} title={link.url}>{link.title}</Link></Box>
        ))}
      </Box>
    ))}
  </Box>
)

/**
 * SourceDetails
 *
 * @description "More from the source": the source's own describe answer for the entity, asked for when the
 *              inspector opens it and cached per entity.
 */

const SourceDetails = ({ viewer, entity }: { viewer: Viewer, entity: EntityRef }) => {

  const { described } = useStore(viewer.actions.store)
  const { version } = useStore(viewer.counts)
  useEffect(() => { viewer.actions.describe(entity) }, [refKey(entity), version])

  if (!viewer.actions.canDescribe(entity)) { return null }
  const entry = described[refKey(entity)]

  return (
    <Box>
      <SectionTitle>More from the source</SectionTitle>
      {entry?.status === 'loading' && !entry.details && <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}><CircularProgress size={14} /><Typography variant="body2" sx={{ color: 'text.secondary' }}>Asking the source…</Typography></Box>}
      {entry?.status === 'failed' && <Typography variant="body2" sx={{ color: 'text.secondary' }}>The source could not describe it: {entry.reason}</Typography>}
      {entry?.details && <DetailsDocumentView viewer={viewer} document={entry.details} />}
    </Box>
  )
}

export default SourceDetails
