import React, { useEffect, useRef, useState } from "react"
import EventsGraphRenderer from '../lib/EventsGraph'
import { ContextRequest as IEventsGraphCollectionContextRequest, Message } from '../../contract'
import GraphDataService from '../lib/GraphDataService'
import HUD from './controls/HUD'
import { parseBenchParams } from '../bench/fixtures'
import { startBenchmark } from '../bench/BenchmarkRunner'
import AgentControl, { agentControlFromQuery } from '../lib/AgentControl'
import RoomClient from '../room/RoomClient'

/**
 * EventsGraph
 *
 * @param param
 * @returns
 */

const agentAllowed: boolean = agentControlFromQuery(window.location.search)

const EventsGraph = ({ socket }: any) => {

  const graphRef      = useRef<HTMLDivElement | null>(null)
  const graph         = useRef<EventsGraphRenderer | null>(null)
  const dataService   = useRef<GraphDataService | null>(null)
  const room          = useRef<RoomClient | null>(null)
  const [agentRequest, setAgentRequest] = useState<IEventsGraphCollectionContextRequest | undefined>()
  if (!room.current) { room.current = new RoomClient(socket) }

  /**
   * requestGraphData
   *
   * @returns {void}
   */

  const requestGraphData = (request: IEventsGraphCollectionContextRequest): void => {
    applyEncodingFor(request)
    dataService.current?.requestData(request, (progress: number | undefined): void => {
      graph.current?.clear().showLoader(progress)
    })
  }

  // A context's manifest may carry an encoding profile; without one the scene uses the default look.
  const applyEncodingFor = async (request: IEventsGraphCollectionContextRequest): Promise<void> => {
    try {
      const manifests = await dataService.current?.fetchManifests() || []
      const context = manifests.find((m) => m.oracle.id === request.collection)?.contexts.find((c) => c.id === request.context)
      graph.current?.setEncodingProfile(context?.encoding)
    } catch (err) {
      console.warn('EventsGraph | could not read the oracle manifests', err)
      graph.current?.setEncodingProfile(undefined)
    }
  }

  /**
   * loadGraph
   */

  const loadGraph = (): void => {
    if (graphRef.current && !graph.current) {
      graph.current = new EventsGraphRenderer('events-graph', graphRef.current)

      dataService.current = new GraphDataService(socket)
      dataService.current
        .onGraphMessage((message: Message): void => { graph.current?.applyMessage(message) })
        .onFeedRejected(({ type, reason }): void => { console.warn(`EventsGraph | the server rejected a ${type}: ${reason}`) })

      if (agentAllowed) {
        new AgentControl(socket, () => graph.current, (request: IEventsGraphCollectionContextRequest): void => {
          setAgentRequest(request)
          requestGraphData(request)
        }).start()
      }

      // ?room=<name>&name=<display name> joins a room once the scene exists.
      const query = new URLSearchParams(window.location.search)
      const roomName = query.get('room')
      if (roomName) { void room.current?.join(roomName, query.get('name') || undefined) }

      const benchParams = parseBenchParams(window.location.search)
      if (benchParams) {
        startBenchmark(graph.current, benchParams)
      }
    }
  }

  // Call loadGraph once component is mounted
  useEffect((): void => {
    loadGraph()
  }, [])

  return (
    <div className='events-graph-app' data-mode='scene-focus'>
      <div className="eventsgraph-graph-wrapper" >
        <HUD onRequestControlsUpdate={requestGraphData} room={room.current ?? undefined} selectedRequest={agentRequest}></HUD>
        {agentAllowed && <div className="eg-agent-badge" role="status">Agent control on</div>}
        <div className="graph" ref={graphRef}></div>
      </div>
    </div>
  )
}

// Export
export default EventsGraph