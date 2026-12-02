import React, { useEffect, useState } from 'react'
import { Box, IconButton, Tooltip } from '@mui/material'
import StorageIcon from '@mui/icons-material/Storage'
import GroupsIcon from '@mui/icons-material/Groups'
import AddIcon from '@mui/icons-material/AddCircleOutline'
import SmartToyIcon from '@mui/icons-material/SmartToyOutlined'
import SchoolIcon from '@mui/icons-material/SchoolOutlined'
import { OpenFeedRequest } from '../../../contract'
import RoomClient from '../../room/RoomClient'
import RequestControls from '../controls/requests/RequestControls'
import RoomControls from '../controls/room/RoomControls'
import { CompositionControls } from '../../viewmodel/composition'
import AddDataPanel from './AddDataPanel'
import AssistantPanel from './AssistantPanel'
import { AssistantControls } from '../../viewmodel/assistant/controls'
import LessonRunner from '../../viewmodel/Lesson'
import LessonPanel from './LessonPanel'

// Mounted the first time it is shown and kept, so nothing is asked of the viewer's computer before then.
const OnceShown = ({ shown, children }: { shown: boolean, children: React.ReactNode }) => {
  const [seen, setSeen] = useState(shown)
  useEffect(() => { if (shown) { setSeen(true) } }, [shown])
  return seen ? <Box sx={{ display: shown ? 'block' : 'none' }}>{children}</Box> : null
}

export type RailPanel = 'sources' | 'lessons' | 'add' | 'room' | 'assistant' | undefined

/**
 * LeftRail
 *
 * @description Where feeds are opened, lessons followed, data added, rooms joined and the assistant asked: a narrow rail
 *              of icons, and the panel of the one chosen.
 */

const LeftRail = ({ panel, onPanel, onOpen, selectedRequest, room, composition, assistant, lessons }: {
  panel: RailPanel
  onPanel: (panel: RailPanel) => void
  onOpen: (request: OpenFeedRequest) => void
  selectedRequest?: OpenFeedRequest
  room?: RoomClient
  composition?: CompositionControls
  assistant?: AssistantControls
  lessons?: LessonRunner
}) => (
  <Box className="eg-left-rail" sx={{ display: 'flex', height: '100%', alignItems: 'flex-start' }}>
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, p: 0.5, bgcolor: 'background.paper', borderRight: 1, borderBottom: 1, borderColor: 'divider', borderBottomRightRadius: 8 }}>
      <Tooltip title="Sources" placement="right">
        <IconButton aria-label="Sources" aria-pressed={panel === 'sources'} color={panel === 'sources' ? 'primary' : 'default'} onClick={() => onPanel(panel === 'sources' ? undefined : 'sources')}><StorageIcon /></IconButton>
      </Tooltip>
      {lessons && (
        <Tooltip title="Lessons" placement="right">
          <IconButton aria-label="Lessons" aria-pressed={panel === 'lessons'} color={panel === 'lessons' ? 'primary' : 'default'} onClick={() => onPanel(panel === 'lessons' ? undefined : 'lessons')}><SchoolIcon /></IconButton>
        </Tooltip>
      )}
      {composition && (
        <Tooltip title="Add data" placement="right">
          <IconButton aria-label="Add data" aria-pressed={panel === 'add'} color={panel === 'add' ? 'primary' : 'default'} onClick={() => onPanel(panel === 'add' ? undefined : 'add')}><AddIcon /></IconButton>
        </Tooltip>
      )}
      {__ENABLE_ASSISTANT__ && assistant && (
        <Tooltip title="Assistant" placement="right">
          <IconButton aria-label="Assistant" aria-pressed={panel === 'assistant'} color={panel === 'assistant' ? 'primary' : 'default'} onClick={() => onPanel(panel === 'assistant' ? undefined : 'assistant')}><SmartToyIcon /></IconButton>
        </Tooltip>
      )}
      {room && (
        <Tooltip title="Room" placement="right">
          <IconButton aria-label="Room" aria-pressed={panel === 'room'} color={panel === 'room' ? 'primary' : 'default'} onClick={() => onPanel(panel === 'room' ? undefined : 'room')}><GroupsIcon /></IconButton>
        </Tooltip>
      )}
    </Box>
    <Box className="display-window" sx={{ display: panel ? 'block' : 'none', width: panel === 'assistant' ? 380 : 320, maxHeight: '100%' }}>
      <Box sx={{ display: panel === 'sources' ? 'block' : 'none' }}>
        <RequestControls onControlsUpdate={onOpen} selected={selectedRequest} />
      </Box>
      {lessons && panel === 'lessons' && <LessonPanel lessons={lessons} />}
      {composition && panel === 'add' && <AddDataPanel composition={composition} />}
      {room && panel === 'room' && <RoomControls room={room} />}
      {__ENABLE_ASSISTANT__ && assistant && <OnceShown shown={panel === 'assistant'}><AssistantPanel assistant={assistant} /></OnceShown>}
    </Box>
  </Box>
)

export default LeftRail
