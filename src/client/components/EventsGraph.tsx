import React, { useEffect, useRef, useState } from "react"
import { Socket } from 'socket.io-client'
import { OpenFeedAnswer, OpenFeedRequest } from '../../contract'
import { ThemeProvider } from '@mui/material'
import HUD from './controls/HUD'
import { compose, ComposedViewer } from '../app/compose'
import { ViewerProvider } from '../app/ViewerContext'
import { theme } from './hud/theme'
import { HudPaused, NEVER_PAUSED } from './hooks/useStore'

const notReady: OpenFeedAnswer = { ok: false, reason: 'the scene is not ready' }

/**
 * EventsGraph
 *
 * @description Mounts the scene once and hands the composed viewer to the HUD.
 */

const EventsGraph = ({ socket }: { socket: Socket }) => {

  const graphRef = useRef<HTMLDivElement | null>(null)
  const [viewer, setViewer] = useState<ComposedViewer | null>(null)
  const [agentRequest, setAgentRequest] = useState<OpenFeedRequest | undefined>()

  useEffect(() => {
    if (!graphRef.current) { return }
    setViewer(compose({ element: graphRef.current, socket, onAgentRequest: setAgentRequest }))
  }, [])

  const open = (request: OpenFeedRequest): Promise<OpenFeedAnswer> => viewer?.open(request) ?? Promise.resolve(notReady)

  return (
    <ThemeProvider theme={theme}>
      <ViewerProvider viewer={viewer}>
        <div className='events-graph-app' data-mode='scene-focus'>
          <div className="eventsgraph-graph-wrapper" >
            <HudPaused.Provider value={viewer?.immersive ?? NEVER_PAUSED}>
              <HUD onRequestControlsUpdate={open} room={viewer?.room} selectedRequest={agentRequest} viewer={viewer ?? undefined}></HUD>
            </HudPaused.Provider>
            <div className="graph" ref={graphRef}></div>
          </div>
        </div>
      </ViewerProvider>
    </ThemeProvider>
  )
}

export default EventsGraph
