import React, { useState } from 'react'
import { Box, Button, CircularProgress } from '@mui/material'
import OpenInNewIcon from '@mui/icons-material/OpenInNew'
import { DetailsDocument } from '../../../contract'
import { Viewer } from '../../app/Viewer'
import { useStore } from '../hooks/useStore'
import { AvailableAction } from '../../viewmodel/EntityDetails'
import { EntityRef, refKey } from '../../viewmodel/refs'
import { DetailsDocumentView } from './SourceDetails'

/**
 * ActionMenu
 *
 * @description What the viewer can do with an entity beyond looking at it: links that open in a new tab, and reads
 *              the source answers. A details answer shows below the buttons; any other answer becomes a note.
 */

const ActionMenu = ({ viewer, actions, entity }: { viewer: Viewer, actions: AvailableAction[], entity: EntityRef }) => {

  const { running } = useStore(viewer.actions.store)
  const [answer, setAnswer] = useState<{ label: string, document: DetailsDocument } | undefined>()
  const busy = running[refKey(entity)]

  if (!actions.length) { return null }

  const run = async (action: AvailableAction): Promise<void> => {
    const document = await viewer.actions.run(action.id, entity)
    setAnswer(document ? { label: action.label, document } : undefined)
  }

  return (
    <Box sx={{ mt: 1 }}>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
        {actions.map((action) => action.effect === 'navigate' && action.url
          ? <Button key={action.id} size="small" variant="outlined" endIcon={<OpenInNewIcon />} title={action.description ?? action.url} onClick={() => viewer.navigate(action.url as string)}>{action.label}</Button>
          : (
            <Button key={action.id} size="small" variant="outlined" disabled={!!busy} title={action.description} onClick={() => void run(action)}
              startIcon={busy === action.id ? <CircularProgress size={12} /> : undefined}>
              {action.label}
            </Button>
          ))}
      </Box>
      {answer && <Box sx={{ mt: 1 }}><DetailsDocumentView viewer={viewer} document={answer.document} /></Box>}
    </Box>
  )
}

export default ActionMenu
