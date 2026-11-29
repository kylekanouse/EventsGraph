import React from 'react'
import { Box, IconButton, Tooltip } from '@mui/material'
import StorageIcon from '@mui/icons-material/Storage'
import GroupsIcon from '@mui/icons-material/Groups'
import AddIcon from '@mui/icons-material/AddCircleOutline'
import { OpenFeedRequest } from '../../../contract'
import RoomClient from '../../room/RoomClient'
import RequestControls from '../controls/requests/RequestControls'
import RoomControls from '../controls/room/RoomControls'
import { CompositionControls } from '../../viewmodel/composition'
import AddDataPanel from './AddDataPanel'

export type RailPanel = 'sources' | 'add' | 'room' | undefined

/**
 * LeftRail
 *
 * @description Where feeds are opened, data added and rooms joined: a narrow rail of icons, and the panel of the one chosen.
 */

const LeftRail = ({ panel, onPanel, onOpen, selectedRequest, room, composition }: {
  panel: RailPanel
  onPanel: (panel: RailPanel) => void
  onOpen: (request: OpenFeedRequest) => void
  selectedRequest?: OpenFeedRequest
  room?: RoomClient
  composition?: CompositionControls
}) => (
  <Box className="eg-left-rail" sx={{ display: 'flex', height: '100%', alignItems: 'flex-start' }}>
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, p: 0.5, bgcolor: 'background.paper', borderRight: 1, borderBottom: 1, borderColor: 'divider', borderBottomRightRadius: 8 }}>
      <Tooltip title="Sources" placement="right">
        <IconButton aria-label="Sources" aria-pressed={panel === 'sources'} color={panel === 'sources' ? 'primary' : 'default'} onClick={() => onPanel(panel === 'sources' ? undefined : 'sources')}><StorageIcon /></IconButton>
      </Tooltip>
      {composition && (
        <Tooltip title="Add data" placement="right">
          <IconButton aria-label="Add data" aria-pressed={panel === 'add'} color={panel === 'add' ? 'primary' : 'default'} onClick={() => onPanel(panel === 'add' ? undefined : 'add')}><AddIcon /></IconButton>
        </Tooltip>
      )}
      {room && (
        <Tooltip title="Room" placement="right">
          <IconButton aria-label="Room" aria-pressed={panel === 'room'} color={panel === 'room' ? 'primary' : 'default'} onClick={() => onPanel(panel === 'room' ? undefined : 'room')}><GroupsIcon /></IconButton>
        </Tooltip>
      )}
    </Box>
    <Box className="display-window" sx={{ display: panel ? 'block' : 'none', width: 320, maxHeight: '100%' }}>
      <Box sx={{ display: panel === 'sources' ? 'block' : 'none' }}>
        <RequestControls onControlsUpdate={onOpen} selected={selectedRequest} />
      </Box>
      {composition && panel === 'add' && <AddDataPanel composition={composition} />}
      {room && panel === 'room' && <RoomControls room={room} />}
    </Box>
  </Box>
)

export default LeftRail
