import { Socket } from 'socket.io-client'
import { Manifest, ManifestContext, Message, OpenFeedAnswer, OpenFeedRequest } from '../../contract'
import EventsGraphRenderer from '../lib/EventsGraph'
import FeedClient from '../feed/FeedClient'
import AgentControl, { agentControlFromQuery } from '../lib/AgentControl'
import RoomClient from '../room/RoomClient'
import SelectionBridge from '../lib/SelectionBridge'
import Selection from '../viewmodel/Selection'
import FeedStatus from '../viewmodel/FeedStatus'
import EventLog from '../viewmodel/EventLog'
import { find } from '../viewmodel/find'
import { createStore } from '../viewmodel/store'
import InteractionModeManager from '../lib/InteractionModeManager'
import FocusManager from '../lib/FocusManager'
import { parseBenchParams } from '../bench/fixtures'
import { startBenchmark } from '../bench/BenchmarkRunner'
import { Presence, SceneCounts, Viewer } from './Viewer'

export interface ComposedViewer extends Viewer {
  scene: EventsGraphRenderer
  feeds: FeedClient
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

const LOG_TICK_MS: number = 1000

export const compose = ({ element, socket, search = window.location.search, onAgentRequest }: ComposeOptions): ComposedViewer => {

  const scene = new EventsGraphRenderer('events-graph', element)
  const renderer = scene.renderer
  const selection = new Selection()
  const bridge = new SelectionBridge(selection, scene.legacyFocus())
  const room = new RoomClient(socket)
  const status = new FeedStatus()
  const log = new EventLog()
  const counts = createStore<SceneCounts>({ nodes: 0, links: 0 })
  const presence = createStore<Presence>({ people: 0 })
  const agentAllowed = agentControlFromQuery(search)
  let manifests: Manifest[] = []
  let lastRequest: OpenFeedRequest | undefined

  const feeds = new FeedClient(socket)
    .onMessage((message: Message): void => { scene.applyMessage(message) })
    .onRejected((rejected): void => { status.rejected(rejected) })
    .onHealth((health): void => { status.health(health) })
    .onEnded((ended): void => {
      status.ended(ended)
      scene.hideLoader()
    })

  const unobserve = scene.observeFeed({
    onMessage: (message, outcome): void => {
      status.message(message, outcome)
      if (message.type === 'activity') { log.activity(message.activity) }
    },
    onInvalid: (): void => { status.invalid() },
  })

  const countScene = (): void => { counts.set({ nodes: renderer.size, links: renderer.stats().links }) }
  const offScene = [renderer.on('loaded', countScene), renderer.on('changed', countScene)]
  const offRoom = room.onChange((state) => presence.set({ room: state.room, people: state.room ? state.participants.length + 1 : 0 }))
  const logTimer = setInterval(() => log.tick(), LOG_TICK_MS)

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

  const titleFor = (request: OpenFeedRequest) => {
    const manifest = manifests.find((m) => m.oracle.id === request.oracle)
    const context = findContext(manifests, request)
    return { title: { oracle: manifest?.oracle.label ?? request.oracle, context: context?.label ?? request.context }, streamable: context?.streamable }
  }

  const open = async (request: OpenFeedRequest): Promise<OpenFeedAnswer> => {
    lastRequest = request
    const known = titleFor(request)
    status.opening(request, known.title, known.streamable)
    void applyEncodingFor(request).then(() => {
      if (lastRequest !== request) { return }
      const found = titleFor(request)
      status.describe(found.title, found.streamable)
    })
    selection.reset()
    log.reset()
    scene.clear().showLoader()
    const answer = await feeds.open(request)
    if (lastRequest === request) { status.opened(answer) }
    if (!answer.ok) { scene.hideLoader() }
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
    scene, feeds, room, selection, status, log, counts, presence, agentAllowed, open,
    retry: (): void => { if (lastRequest) { void open(lastRequest) } },
    find: (query) => find(renderer, query),
    useHud: (): void => { InteractionModeManager.enterHudMode() },
    useScene: (): void => {
      InteractionModeManager.enterSceneFocus()
      FocusManager.restoreSceneFocus()
    },
    dispose: (): void => {
      clearInterval(logTimer)
      offScene.forEach((off) => off())
      offRoom()
      unobserve()
      status.dispose()
      log.dispose()
      agent?.dispose()
      bridge.dispose()
      feeds.dispose()
    },
  }
}
