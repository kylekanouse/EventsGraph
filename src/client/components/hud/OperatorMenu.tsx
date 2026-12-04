import React, { useState } from 'react'
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Divider, ListItemText, Menu, MenuItem, TextField, Typography } from '@mui/material'
import AdminPanelSettingsIcon from '@mui/icons-material/AdminPanelSettings'
import OperatorConsole, { describeGap } from '../../viewmodel/operator'
import { useStore } from '../hooks/useStore'

/**
 * OperatorMenu
 *
 * @description The operator's controls, in the status bar: sign in with the server's operator token, then run a
 *              control, which changes the world for every viewer; and the gaps, what sources leave viewers to guess.
 *              Absent for everyone else.
 */

const GAPS_SHOWN: number = 12

const OperatorMenu = ({ operator }: { operator: OperatorConsole }) => {

  const state = useStore(operator.store)
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const [asking, setAsking] = useState(false)
  const [token, setToken] = useState('')

  if (!state.offered) { return null }

  const signIn = async (): Promise<void> => {
    if (await operator.signIn(token.trim())) { setAsking(false) }
    setToken('')
  }

  return (
    <>
      <Button size="small" color={state.signedIn ? 'warning' : 'inherit'} startIcon={<AdminPanelSettingsIcon sx={{ fontSize: 18 }} />} disabled={state.busy}
        onClick={(event) => state.signedIn ? setAnchor(event.currentTarget) : setAsking(true)} sx={{ textTransform: 'none', py: 0 }}>
        {state.signedIn ? 'Operator' : 'Operator sign-in'}
      </Button>
      <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)}>
        {state.choices.map((choice) => (
          <MenuItem key={choice.key} disabled={state.busy} onClick={() => { setAnchor(null); void operator.run(choice) }}>
            <ListItemText primary={choice.label} secondary={choice.description} slotProps={{ secondary: { sx: { maxWidth: 320, whiteSpace: 'normal' } } }} />
          </MenuItem>
        ))}
        {!state.choices.length && <MenuItem disabled>No controls this menu can run</MenuItem>}
        <MenuItem disabled={state.busy} onClick={() => { setAnchor(null); void operator.refresh() }}>
          <ListItemText primary="Re-read sources" secondary="Reads every source's manifest again. New contexts show in the request menu; scenes already open keep the declarations their feed opened with." slotProps={{ secondary: { sx: { maxWidth: 320, whiteSpace: 'normal' } } }} />
        </MenuItem>
        <MenuItem disabled={state.busy} onClick={() => { setAnchor(null); void operator.reload() }}>
          <ListItemText primary="Reload configuration" secondary="Reads the sources file and the ontology file again, adding, replacing and removing sources. Feeds already open run on as they were until closed; an invalid file is refused." slotProps={{ secondary: { sx: { maxWidth: 320, whiteSpace: 'normal' } } }} />
        </MenuItem>
        <Divider />
        <Typography variant="overline" component="div" sx={{ px: 2, color: 'text.secondary' }}>{state.gaps.length ? `Gaps (${state.gaps.length})` : 'No gaps'}</Typography>
        {state.gaps.slice(0, GAPS_SHOWN).map((gap) => (
          <Typography key={describeGap(gap)} variant="body2" component="div" sx={{ px: 2, py: 0.25, maxWidth: 360, color: 'text.secondary' }}>{describeGap(gap)}</Typography>
        ))}
        {state.gaps.length > GAPS_SHOWN && <Typography variant="caption" component="div" sx={{ px: 2, color: 'text.secondary' }}>and {state.gaps.length - GAPS_SHOWN} more</Typography>}
        <Divider />
        <MenuItem onClick={() => { setAnchor(null); operator.signOut() }}>Sign out</MenuItem>
      </Menu>
      {state.note && (
        <Typography variant="body2" role="status" sx={{ color: state.note.kind === 'error' ? 'error.main' : 'text.secondary', maxWidth: 280, overflow: 'hidden', textOverflow: 'ellipsis' }} title={state.note.text}>{state.note.text}</Typography>
      )}
      <Dialog open={asking} onClose={() => setAsking(false)}>
        <DialogTitle>Operator sign-in</DialogTitle>
        <DialogContent>
          <Box component="form" onSubmit={(event: React.FormEvent) => { event.preventDefault(); void signIn() }}>
            <TextField autoFocus fullWidth type="password" label="Operator token" value={token} onChange={(event) => setToken(event.target.value)} autoComplete="off" sx={{ mt: 1 }} />
            <Typography variant="caption" component="p" sx={{ color: 'text.secondary', mt: 1 }}>Kept in this browser tab's session until you sign out or close it.</Typography>
            {state.note?.kind === 'error' && <Typography variant="body2" sx={{ color: 'error.main', mt: 1 }}>{state.note.text}</Typography>}
          </Box>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setAsking(false)}>Cancel</Button>
          <Button variant="contained" disabled={!token.trim() || state.busy} onClick={() => void signIn()}>Sign in</Button>
        </DialogActions>
      </Dialog>
    </>
  )
}

export default OperatorMenu
