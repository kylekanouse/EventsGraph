import React, { useEffect, useRef, useState } from "react"
import { Socket } from 'socket.io-client'
import { OpenFeedAnswer, OpenFeedRequest } from '../../contract'
import HUD from './controls/HUD'
import { compose, Viewer } from '../app/compose'
import { ViewerProvider } from '../app/ViewerContext'

const notReady: OpenFeedAnswer = { ok: false, reason: 'the scene is not ready' }

/**
 * EventsGraph
 *
 * @description Mounts the scene once and hands the composed viewer to the HUD.
 */

const EventsGraph = ({ socket }: { socket: Socket }) => {

  const graphRef = useRef<HTMLDivElement | null>(null)
  const [viewer, setViewer] = useState<Viewer | null>(null)
  const [agentRequest, setAgentRequest] = useState<OpenFeedRequest | undefined>()

  useEffect(() => {
    if (!graphRef.current) { return }
    setViewer(compose({ element: graphRef.current, socket, onAgentRequest: setAgentRequest }))
  }, [])

  const open = (request: OpenFeedRequest): Promise<OpenFeedAnswer> => viewer?.open(request) ?? Promise.resolve(notReady)

  return (
    <ViewerProvider viewer={viewer}>
      <div className='events-graph-app' data-mode='scene-focus'>
        <div className="eventsgraph-graph-wrapper" >
          <HUD onRequestControlsUpdate={open} room={viewer?.room} selectedRequest={agentRequest}></HUD>
          {viewer?.agentAllowed && <div className="eg-agent-badge" role="status">Agent control on</div>}
          <div className="graph" ref={graphRef}></div>
        </div>
      </div>
    </ViewerProvider>
  )
}

export default EventsGraph
