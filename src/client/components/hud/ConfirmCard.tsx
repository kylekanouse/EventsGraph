import React from 'react'
import { Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, Typography } from '@mui/material'
import { Viewer } from '../../app/Viewer'
import { useStore } from '../hooks/useStore'

/**
 * ConfirmCard
 *
 * @description The write waiting for the person: the source's words as the server rendered them, who asked, and
 *              until when the agreement holds. Closing the card any way but Agree declines.
 */

const ConfirmCard = ({ viewer }: { viewer: Viewer }) => {

  const confirming = useStore(viewer.actions.store).confirming
  if (!confirming) { return null }
  const until = new Date(confirming.expiresAt).toLocaleTimeString()

  return (
    <Dialog open onClose={() => viewer.actions.decline()} aria-labelledby="eg-confirm-title" className="eg-confirm">
      <DialogTitle id="eg-confirm-title">{confirming.label}</DialogTitle>
      <DialogContent>
        <DialogContentText sx={{ whiteSpace: 'pre-wrap', color: 'text.primary' }}>{confirming.text}</DialogContentText>
        <Typography variant="body2" sx={{ color: 'text.secondary', mt: 2 }}>
          {confirming.by === 'assistant' ? 'The assistant proposes this. ' : ''}Agree by {until}; after that, ask again.
        </Typography>
      </DialogContent>
      <DialogActions>
        <Button autoFocus onClick={() => viewer.actions.decline()}>Decline</Button>
        <Button variant="contained" color="warning" onClick={() => viewer.actions.agree()}>Agree</Button>
      </DialogActions>
    </Dialog>
  )
}

export default ConfirmCard
