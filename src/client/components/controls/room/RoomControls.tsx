import React, { useEffect, useState } from 'react'
import { Box, Button, FormHelperText, TextField, Typography } from '@mui/material'
import RoomClient, { RoomState } from '../../../room/RoomClient'
import FocusManager from '../../../lib/FocusManager'

interface RoomControlsProps {
  room: RoomClient
}

const Dot = ({ color }: { color: string }) => (
  <span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: 5, background: color, marginRight: 6 }} />
)

/**
 * RoomControls
 *
 * @description Join or leave a room, and see who else is in it. A room shares where people are, not their graphs.
 */

const RoomControls = ({ room }: RoomControlsProps) => {

  const [state, setState] = useState<RoomState>(room.state)
  const [roomName, setRoomName] = useState<string>(room.state.room || '')
  const [name, setName] = useState<string>('')
  const [busy, setBusy] = useState<boolean>(false)

  useEffect(() => room.onChange(setState), [room])

  const join = async (): Promise<void> => {
    setBusy(true)
    try { await room.join(roomName.trim().toLowerCase(), name.trim() || undefined) } finally { setBusy(false) }
    FocusManager.restoreSceneFocus()
  }

  const leave = async (): Promise<void> => {
    setBusy(true)
    try { await room.leave() } finally { setBusy(false) }
    FocusManager.restoreSceneFocus()
  }

  return (
    <Box className="eg-room-controls" sx={{ display: 'flex', flexDirection: 'column', gap: 1, mt: 2, minWidth: 220 }}>
      <Typography variant="subtitle2">Room</Typography>
      {state.room ? (
        <>
          <Typography variant="body2"><Dot color={state.you?.color || '#fff'} />{state.you?.name} in <b>{state.room}</b></Typography>
          {state.participants.map((p) => <Typography key={p.id} variant="body2"><Dot color={p.color} />{p.name}</Typography>)}
          {state.participants.length === 0 && <Typography variant="body2">No one else is here yet</Typography>}
          <Button variant="outlined" onClick={leave} disabled={busy}>Leave room</Button>
        </>
      ) : (
        <>
          <TextField size="small" label="Room" value={roomName} onChange={(e) => setRoomName(e.target.value)} />
          <TextField size="small" label="Your name" value={name} onChange={(e) => setName(e.target.value)} />
          <Button variant="outlined" onClick={join} disabled={busy || !roomName.trim()}>Join room</Button>
        </>
      )}
      {state.error && <FormHelperText error>{state.error}</FormHelperText>}
      <FormHelperText>Others in a room see where you are, not your graph.</FormHelperText>
    </Box>
  )
}

export default RoomControls
