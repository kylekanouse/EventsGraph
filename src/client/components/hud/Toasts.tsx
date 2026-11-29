import React from 'react'
import { Alert, Box, Button } from '@mui/material'
import { Viewer } from '../../app/Viewer'
import { useStore } from '../hooks/useStore'

/**
 * Toasts
 *
 * @description Feed failures, newest last, until the viewer dismisses them. Only failures are toasts; the status bar
 *              carries everything else.
 */

const Toasts = ({ viewer }: { viewer: Viewer }) => {

  const { toasts } = useStore(viewer.status.store)

  if (!toasts.length) { return null }

  return (
    <Box className="eg-toasts" sx={{ position: 'fixed', bottom: 24, left: '50%', transform: 'translateX(-50%)', display: 'flex', flexDirection: 'column', gap: 1, width: 'min(560px, 90vw)', zIndex: 1300 }}>
      {toasts.map((toast) => (
        <Alert
          key={toast.id}
          severity={toast.severity}
          variant="filled"
          onClose={() => viewer.status.dismiss(toast.id)}
          action={toast.retry ? (
            <>
              <Button color="inherit" size="small" onClick={() => { viewer.status.dismiss(toast.id); viewer.retry() }}>Retry</Button>
              <Button color="inherit" size="small" onClick={() => viewer.status.dismiss(toast.id)}>Dismiss</Button>
            </>
          ) : undefined}
        >
          {toast.text}
        </Alert>
      ))}
    </Box>
  )
}

export default Toasts
