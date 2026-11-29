import React from 'react'
import { Box, Button } from '@mui/material'
import OpenInNewIcon from '@mui/icons-material/OpenInNew'
import { Viewer } from '../../app/Viewer'
import { AvailableAction } from '../../viewmodel/EntityDetails'

/**
 * ActionMenu
 *
 * @description What the viewer can do with an entity beyond looking at it.
 */

const ActionMenu = ({ viewer, actions }: { viewer: Viewer, actions: AvailableAction[] }) => {
  if (!actions.length) { return null }
  return (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mt: 1 }}>
      {actions.map((action) => action.effect === 'navigate' && action.url
        ? <Button key={action.id} size="small" variant="outlined" endIcon={<OpenInNewIcon />} title={action.description ?? action.url} onClick={() => viewer.navigate(action.url as string)}>{action.label}</Button>
        : null)}
    </Box>
  )
}

export default ActionMenu
