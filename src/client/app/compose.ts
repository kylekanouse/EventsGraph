import { Socket } from 'socket.io-client'
import { Manifest, ManifestContext, Message, OpenFeedAnswer, OpenFeedRequest } from '../../contract'
import EventsGraphRenderer from '../lib/EventsGraph'
import FeedClient from '../feed/FeedClient'
import AgentControl, { agentControlFromQuery } from '../lib/AgentControl'
import RoomClient from '../room/RoomClient'
import SelectionBridge from '../lib/SelectionBridge'
import Selection from '../viewmodel/Selection'
import { parseBenchParams } from '../bench/fixtures'
import { startBenchmark } from '../bench/BenchmarkRunner'

export interface Viewer {
  scene: EventsGraphRenderer
  feeds: FeedClient
  room: RoomClient
  selection: Selection
  agentAllowed: boolean
  open(request: OpenFeedRequest): Promise<OpenFeedAnswer>
  dispose(): void
}

export interface ComposeOptions {
  element: HTMLElement
  socket: Socket
  search?: string
  // A feed an agent opened, so the request menu can show it.
  onAgentRequest?: (request: OpenFeedRequest) => void
}

const findContext = (manifests: Manifest[], request: OpenFeedRequest): ManifestContext | undefined =>
  manifests.find((m) => m.oracle.id === request.oracle)?.contexts.find((c) => c.id === request.context)

/**
 * compose
 *
 * @description The composition root: builds the scene, the feed, the view models and the bridges between them,
 *              and opens feeds through one path for the HUD and the agent alike.
 */

export const compose = ({ element, socket, search = window.location.search, onAgentRequest }: ComposeOptions): Viewer => {

  const scene = new EventsGraphRenderer('events-graph', element)
  const selection = new Selection()
  const bridge = new SelectionBridge(selection, scene.legacyFocus())
  const room = new RoomClient(socket)
  const agentAllowed = agentControlFromQuery(search)
  let manifests: Manifest[] = []

  const feeds = new FeedClient(socket)
    .onMessage((message: Message): void => { scene.applyMessage(message) })
    .onRejected(({ type, reason }): void => { console.warn(`EventsGraph | the server rejected a ${type}: ${reason}`) })
    .onEnded(({ status, reason }): void => {
      if (status === 'failed') { console.warn(`EventsGraph | the feed failed: ${reason}`) }
      scene.hideLoader()
    })

  // A context missing from the manifests read so far may belong to a source that came up since, so they are read again.
  const contextFor = async (request: OpenFeedRequest): Promise<ManifestContext | undefined> => {
    let context = findContext(manifests, request)
    if (!context) {
      manifests = await feeds.fetchManifests()
      context = findContext(manifests, request)
    }
    return context
  }

  const applyEncodingFor = async (request: OpenFeedRequest): Promise<void> => {
    try {
      scene.setEncodingProfile((await contextFor(request))?.encoding)
    } catch (err) {
      console.warn('EventsGraph | could not read the oracle manifests', err)
      scene.setEncodingProfile(undefined)
    }
  }

  const open = async (request: OpenFeedRequest): Promise<OpenFeedAnswer> => {
    void applyEncodingFor(request)
    selection.reset()
    scene.clear().showLoader()
    const answer = await feeds.open(request)
    if (!answer.ok) {
      console.warn(`EventsGraph | could not open ${request.oracle}/${request.context}: ${answer.reason}`)
      scene.hideLoader()
    }
    return answer
  }

  const agent = agentAllowed
    ? new AgentControl(socket, () => scene, (request: OpenFeedRequest): Promise<OpenFeedAnswer> => {
      onAgentRequest?.(request)
      return open(request)
    }).start()
    : undefined

  // ?room=<name>&name=<display name> joins a room once the scene exists.
  const query = new URLSearchParams(search)
  const roomName = query.get('room')
  if (roomName) { void room.join(roomName, query.get('name') || undefined) }

  const benchParams = parseBenchParams(search)
  if (benchParams) { startBenchmark(scene, benchParams) }

  return {
    scene, feeds, room, selection, agentAllowed, open,
    dispose: (): void => {
      agent?.dispose()
      bridge.dispose()
      feeds.dispose()
    },
  }
}
