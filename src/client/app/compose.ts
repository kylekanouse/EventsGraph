import { Socket } from 'socket.io-client'
import { Raycaster, Vector2 } from 'three'
import { Activity, Asset, Manifest, ManifestContext, Message, Ontology, OpenFeedAnswer, OpenFeedRequest, RunIntentAnswer, RunIntentRequest, entityType, relationType } from '../../contract'
import EventsGraphRenderer from '../lib/EventsGraph'
import FeedClient from '../feed/FeedClient'
import { ContractMismatch, Withheld, startupManifests } from '../lib/manifests'
import AgentControl, { agentControlFromQuery } from '../lib/AgentControl'
import { openFromQuery } from './openLink'
import RoomClient from '../room/RoomClient'
import SelectionBridge from '../lib/SelectionBridge'
import HeadsetController from '../lib/headset/HeadsetController'
import Selection, { mergedInto } from '../viewmodel/Selection'
import FeedStatus from '../viewmodel/FeedStatus'
import EventLog from '../viewmodel/EventLog'
import Transitions from '../viewmodel/Transitions'
import AudioControls from '../viewmodel/AudioControls'
import Acknowledgement from '../viewmodel/Acknowledgement'
import { Occurrence, SYSTEM_CUES, SystemCue, cueForm } from '../viewmodel/expression/lexicon'
import { cueOf } from '../encoding/sound'
import { find } from '../viewmodel/find'
import { createStore, createThrottle } from '../viewmodel/store'
import ViewFilter from '../viewmodel/ViewFilter'
import Layers, { LayerSetup, LayerState, creditsOf } from '../viewmodel/Layers'
import OperatorConsole from '../viewmodel/operator'
import { NO_VIEWS, ViewsState } from '../viewmodel/views'
import Semantics from '../viewmodel/Semantics'
import { MessageBy, fieldChanges } from '../viewmodel/EventLog'
import { layerRows } from '../viewmodel/paging'
import { DetailsInputs, buildDetails, buildHoverSummary, buildOverview, nodeOrder } from '../viewmodel/EntityDetails'
import { legendFromGrammar, soundSection } from '../viewmodel/legend'
import ActionClient, { DECLINED, availableActions, canDescribe, sceneActions } from '../viewmodel/actions'
import IntentForm from '../viewmodel/intentForm'
import { EntityRef, isNodeRef, refKey, sameRef } from '../viewmodel/refs'
import { Rgb, SceneEncoding } from '../engine/scene/SceneRenderer'
import { createDefaultEncoding } from '../engine/render/defaultEncoding'
import { DEFAULT_THEME } from '../theme'
import { identityColour } from '../encoding/identity'
import InteractionModeManager from '../lib/InteractionModeManager'
import FocusManager from '../lib/FocusManager'
import { parseBenchParams } from '../bench/fixtures'
import { Catalogue, foundationControl, foundationLayers } from './foundation/foundationControl'
import { derivedGeometry, followsLayout } from './derived'
import { browserMemory } from './remember'
import { operatorHttp, sessionTokens } from './operatorHttp'
import { about, offers } from '../lib/server'
import { axisKeyOf, northBearing } from './space/keys'
import { TRAVEL_MS, spaceControl } from './space/spaceControl'
import { cameraBounds, clampCamera, desktopHome, fitPose, flatPlane, headsetTransform, pinnedToExtent, unplace } from './space/systems'
import { fitOnce } from './space/fitOnce'
import { PredictionResult, predictionActivity } from '../viewmodel/Prediction'
import { axisWriting, predictionTerms } from './predictionTerms'
import AlgorithmMarks from './algorithmMarks'
import { Edge, GraphInput, breadthFirst, pathTo, shortestPaths, spanningForest } from '../viewmodel/algorithms'
import type { ReferenceItem } from '../engine/scene/SceneRenderer'
import { CompleteView as ViewSpec } from '../../contract'
import { chooseView, viewsOf } from './space/chooseView'
import { earnedViews } from './space/earned'
import { groundColours } from './space/groundColours'
import { mergeById, patchView } from '../../compose/views'
import { withProposals } from '../../compose/ontology'
import { startBenchmark } from '../bench/BenchmarkRunner'
import { parsePerfSeconds, startSessionSampler } from '../bench/SessionSampler'
import Composition from '../world/Composition'
import { askable } from '../viewmodel/composition'
import { SceneCommands, queryScene, refName } from '../viewmodel/sceneCommands'
import { createAssistant } from './assistant'
import ProviderDirectory from '../assistant/directory'
import { credentialStore } from '../assistant/credentials'
import { proxyProvider } from '../assistant/proxy'
import { typeLayer } from '../viewmodel/Layers'
import LessonRunner from '../viewmodel/Lesson'
import { fetchLessons } from '../lib/lessons'
import { fetchFeatured } from '../lib/featured'
import { StartHere, startHere } from '../viewmodel/startHere'
import { AlgorithmState, Inspector, Presence, SceneCounts, Viewer, ViewerActions } from './Viewer'

export interface ComposedViewer extends Viewer {
  scene: EventsGraphRenderer
  feeds: FeedClient
  dispose(): void
}

export interface ComposeOptions {
  element: HTMLElement
  socket: Socket
  search?: string
  // A context for the request menu to show, filled in and not opened: one an agent opened, or one a link names.
  onShowRequest?: (request: OpenFeedRequest) => void
}

const keyOf = (request: OpenFeedRequest): string => `${request.oracle.toLowerCase()}/${request.context}`

const findContext = (manifests: Manifest[], request: OpenFeedRequest): ManifestContext | undefined =>
  manifests.find((m) => m.oracle.id === request.oracle)?.contexts.find((c) => c.id === request.context)

/**
 * compose
 *
 * @description The composition root: builds the scene, the feed, the view models and the bridges between them,
 *              and opens feeds through one path for the HUD and the agent alike.
 */

const LOG_TICK_MS: number = 1000

const BEARING_MS: number = 100

const LAYOUT_FOLLOW_MS: number = 400

const TRANSITION_TICK_MS: number = 250

export const compose = ({ element, socket, search = window.location.search, onShowRequest }: ComposeOptions): ComposedViewer => {

  let placementSeed = ''
  const scene = new EventsGraphRenderer('events-graph', element, { placementSeed: () => placementSeed, focus: DEFAULT_THEME.linear('focus') })
  const renderer = scene.renderer
  // Placement reads each node's coordinates by role, as its type declares them.
  const space = spaceControl(renderer, (id) => {
    const record = renderer.record(id)
    return record ? semantics.get().coordinatesOf(record) : {}
  })
  const credits = createStore<string[]>([])
  const layers = new Layers()
  const views = createStore<ViewsState>(NO_VIEWS)
  const bearing = createStore<number | undefined>(undefined)
  const memory = browserMemory()
  const operator = new OperatorConsole(operatorHttp, sessionTokens(), offers.operator && new URLSearchParams(search).has('operator'))
  const audio = new AudioControls(memory.loadAudio(), (settings) => scene.setAudio(settings), (preferences) => memory.saveAudio(preferences))
  const acknowledgement = new Acknowledgement()
  // A cue's meaning, played without a position: Events Graph's own cues in the system voice, examples in the first.
  const playMeaning = (cue: Occurrence, voice: number | 'system', key: string): void => {
    const form = cueForm(cue)
    if (form) { renderer.previewCue(cueOf(form, DEFAULT_THEME.sound, voice, 0.5, key)) }
  }
  const playSystem = (name: SystemCue): void => playMeaning(SYSTEM_CUES[name], 'system', `system:${name}`)
  let firstSnapshotPending = false
  let drawnFoundation = new Set<string>()
  const foundation = foundationControl(renderer, () => catalogue, (ids) => {
    drawnFoundation = new Set(ids)
    refreshCredits()
  })
  const selection = new Selection()
  const bridge = new SelectionBridge(selection, scene.legacyFocus())
  const room = new RoomClient(socket)
  const status = new FeedStatus()
  const log = new EventLog()
  const transitions = new Transitions()
  const filter = new ViewFilter()
  const semantics = createStore<Semantics>(Semantics.empty)
  const counts = createStore<SceneCounts>({ nodes: 0, links: 0, version: 0 })
  const presence = createStore<Presence>({ people: 0 })
  const agentAllowed = offers.agents && agentControlFromQuery(search)
  let manifests: Manifest[] = []
  let withheld: Withheld = {}
  let ontology: Ontology | undefined
  let catalogue: Catalogue = new Map()
  let lastRequest: OpenFeedRequest | undefined

  const feeds = new FeedClient(socket)
    .onMessage((message: Message): void => { composition.server(message) })
    .onRejected((rejected): void => {
      status.rejected(rejected)
      playSystem('rejected')
    })
    .onHealth((health): void => { status.health(health) })
    .onEnded((ended): void => {
      status.ended(ended)
      scene.hideLoader()
    })

  const composition = new Composition((message) => scene.applyMessage(message), feeds)

  // What an occurrence means for this viewer's attention: a recovery acknowledges the onset it answers; a major one
  // waits to be acknowledged.
  const heard = (activity: Activity): ReturnType<Semantics['occurrenceOf']> => {
    const at = activity.node ?? activity.source
    const reading = semantics.get().occurrenceOf(activity, at ? renderer.record(at) : undefined)
    acknowledgement.arrived(activity.kind, activity.node)
    if (reading.salience === 'major') {
      acknowledgement.raise({ id: activity.id, kind: activity.kind, ...(activity.node ? { node: activity.node } : {}), ...(reading.direction === 'onset' && reading.pairs ? { answeredBy: reading.pairs } : {}), ...(activity.label ? { label: activity.label } : {}) })
    }
    return reading
  }

  const unobserve = scene.observeFeed({
    wantsPrevious: true,
    onMessage: (message, outcome): void => {
      status.message(message, outcome)
      if (message.type === 'activity') {
        log.activity(message.activity)
        const at = message.activity.node
        if (at && heard(message.activity).direction) { transitions.declared(at) }
      }
      if (message.type === 'snapshot' && firstSnapshotPending) {
        firstSnapshotPending = false
        if (!scene.hasFirstLoadSound) { playSystem('firstSnapshot') }
      }
      if (message.type === 'error') { playSystem('rejected') }
      if (message.type === 'snapshot') {
        log.touch(message.graph.nodes.map((node) => node.id), message.at)
        message.activities?.forEach((activity) => log.activity(activity, Date.parse(activity.at)))
      }
      if (message.type === 'delta' && outcome.changes) {
        const { changes, previous } = outcome
        if (message.identity) {
          const into = mergedInto(message.identity)
          selection.follow(into)
          const isolated = filter.state.isolate
          if (isolated && isNodeRef(isolated) && into.has(isolated.node)) { filter.isolate({ node: into.get(isolated.node) as string }) }
        }
        changes.removedNodes.forEach((id) => log.removed(id, previous?.get(id)?.label))
        changes.addedNodes.forEach((id) => log.added(id, renderer.record(id)?.label))
        changes.updatedNodes.forEach((id) => {
          const before = previous?.get(id), after = renderer.record(id)
          if (before && after) {
            log.changed(id, fieldChanges(before, after), after.label)
            transitions.changed(id, semantics.get().healthOf(before), semantics.get().healthOf(after))
          }
        })
        log.touch([...changes.addedNodes, ...changes.updatedNodes], message.at)
      }
    },
    onInvalid: (): void => { status.invalid() },
  })

  let version = 0
  const countThrottle = createThrottle(() => counts.set({ nodes: renderer.size, links: renderer.stats().links, version: ++version }), 250)
  const exists = (ref: EntityRef): boolean => isNodeRef(ref) ? renderer.record(ref.node) !== undefined : renderer.linkRecord(ref.link.source, ref.link.target) !== undefined
  const onScene = (): void => {
    countThrottle.mark()
    selection.forget(exists)
    const isolated = filter.state.isolate
    if (isolated && !exists(isolated)) { filter.isolate(undefined) }
  }
  const offScene = [renderer.on('loaded', onScene), renderer.on('changed', onScene), renderer.on('loaded', () => earnThrottle.mark()), renderer.on('changed', () => earnThrottle.mark())]

  const offAcknowledge = selection.subscribe((state) => { if (state.selected && isNodeRef(state.selected)) { acknowledgement.acknowledgeNode(state.selected.node) } })

  let lastSelected: EntityRef | undefined
  scene.attachViewModels(filter, layers, () => selection.state.selected, [(cb) => selection.subscribe((state) => {
    if (sameRef(state.selected, lastSelected)) { return }
    lastSelected = state.selected
    cb()
  })], bridge)

  const records = () => [...renderer.nodes()].flatMap((handle) => {
    const record = renderer.record(handle.id)
    return record ? [record] : []
  })
  const links = () => [...renderer.nodes()].flatMap((handle) => [...renderer.links(handle.id)].flatMap(({ link, direction }) => direction === 'out' ? [link] : []))

  // The same encoding the scene draws with, so swatches match what is on screen.
  let encoding: SceneEncoding = createDefaultEncoding(identityColour())
  const swatch = (node: Parameters<SceneEncoding['node']>[0]): Rgb => encoding.node(node).color
  // A read's text stays in the event log after its note has gone, whoever asked, unless the feed changed meanwhile.
  const intentOf = (id: string) => semantics.get().context?.intents?.find((intent) => intent.intent === id)
  const labelOf = (id: string): string => semantics.get().actionLabel(id)
  const logAnswer = (request: RunIntentRequest, answer: RunIntentAnswer, by: MessageBy): void => {
    if (answer.ok && answer.result.type === 'message' && feeds.current === request.feed) {
      const { target: on } = request
      const target = 'node' in on ? { node: on.node } : 'link' in on ? { link: { ...on.link } } : undefined
      log.message({ intent: request.intent, label: labelOf(request.intent), ...(target ? { target } : {}), text: answer.result.text, by })
    }
  }
  // The write the server is waiting on, so its answer is logged as the request that asked for it.
  let waiting: { token: string, request: RunIntentRequest, by: MessageBy } | undefined
  const runIntent = async (request: RunIntentRequest, by: MessageBy): Promise<RunIntentAnswer> => {
    const answer = await feeds.runIntent(request)
    if (answer.ok && answer.result.type === 'confirm') { waiting = { token: answer.result.token, request, by } }
    logAnswer(request, answer, by)
    return answer
  }
  const confirmIntent = async (token: string): Promise<RunIntentAnswer> => {
    const asked = waiting?.token === token ? waiting : undefined
    waiting = undefined
    const answer = await feeds.confirmIntent(token)
    if (asked) { logAnswer(asked.request, answer, asked.by) }
    return answer
  }
  const actionClient = new ActionClient((request) => runIntent(request, 'viewer'), { confirm: confirmIntent, cancel: (token) => feeds.cancelIntent(token) })
  const form = new IntentForm()
  const recordOf = (ref: EntityRef) => isNodeRef(ref) ? renderer.record(ref.node) : renderer.linkRecord(ref.link.source, ref.link.target)
  const algorithm = createStore<AlgorithmState>({})
  const actions: ViewerActions = {
    store: actionClient.store,
    canDescribe: (ref) => {
      const record = recordOf(ref)
      return !!record && askable(ref) && canDescribe(semantics.get().context?.intents, ref, record)
    },
    describe: (ref) => {
      const record = recordOf(ref), feed = feeds.current
      if (record && feed && askable(ref) && canDescribe(semantics.get().context?.intents, ref, record)) { actionClient.describe(feed, ref, record) }
    },
    run: async (action, ref, params = {}) => {
      const feed = feeds.current
      if (!feed) { status.notify('warning', 'No feed is open'); return undefined }
      if (!askable(ref)) { status.notify('warning', `${action}: only the server's own entities can be asked of it`); return undefined }
      const outcome = await actionClient.run(feed, action, ref, params, labelOf(action))
      if (!outcome.ok && outcome.reason === DECLINED) { return undefined }
      playSystem(outcome.ok ? 'actionDone' : 'actionFailed')
      if (!outcome.ok) { status.notify('error', `${action}: ${outcome.reason}`); return undefined }
      if (outcome.text) { status.notify('info', outcome.text) }
      return outcome.details
    },
    scene: () => sceneActions(semantics.get().context?.intents),
    runAlgorithm: (kind) => runAlgorithm(kind),
    algorithm,
    clearAlgorithm: () => clearAlgorithm(),
    runScene: async (intent, params) => {
      const feed = feeds.current
      if (!feed) { status.notify('warning', 'No feed is open'); return }
      const outcome = await actionClient.runScene(feed, intent, params, labelOf(intent))
      if (!outcome.ok && outcome.reason === DECLINED) { return }
      playSystem(outcome.ok ? 'actionDone' : 'actionFailed')
      if (!outcome.ok) { status.notify('error', outcome.reason); return }
      if (outcome.text) { status.notify('info', outcome.text) }
    },
    agree: () => actionClient.agree(),
    decline: () => actionClient.decline(),
    form,
    submitForm: async () => {
      const ready = form.check()
      if (!ready) { return undefined }
      const { state, params } = ready, feed = feeds.current
      if (!feed) { form.refuse('No feed is open'); return undefined }
      if (state.target !== 'scene' && !askable(state.target)) { form.refuse('Only the server\'s own entities can be asked of it'); return undefined }
      const outcome = state.target === 'scene' ? await actionClient.runScene(feed, state.intent, params, labelOf(state.intent)) : await actionClient.run(feed, state.intent, state.target, params, labelOf(state.intent))
      if (!outcome.ok && outcome.reason === DECLINED) { return undefined }
      playSystem(outcome.ok ? 'actionDone' : 'actionFailed')
      if (!outcome.ok) { form.refuse(outcome.reason); return undefined }
      form.close()
      if (outcome.text) { status.notify('info', outcome.text) }
      return outcome.details
    },
  }

  // Graph algorithms run in the viewer, over the nodes and links it shows, so they work on any context's graph; what
  // they find is the viewer's own occurrences, one wave at a time, never a change to the source's graph. What they
  // found stays marked in the focus colour, along the edges and across the nodes, until cleared.
  const ALGORITHM_WAVE_MS = 300
  const ALGORITHM_MAX_MARKS = 500
  let algorithmTimers: Array<ReturnType<typeof setTimeout>> = []
  let algorithmCount = 0
  const marked = new AlgorithmMarks()
  const drawMarks = (): void => {
    if (marked.empty) { renderer.setReference([], 'algorithm'); return }
    const { edges, crosses } = marked.geometry((id) => {
      const handle = renderer.node(id), at = handle?.position()
      return handle && at ? { at: [at.x, at.y, at.z], radius: handle.radius() } : undefined
    })
    const color = DEFAULT_THEME.linear('focus')
    renderer.setReference([
      { id: 'algorithm:edges', kind: 'lines', segments: edges, color, opacity: 1 },
      { id: 'algorithm:nodes', kind: 'lines', segments: crosses, color, opacity: 1 },
    ], 'algorithm')
  }
  const stopAlgorithm = (): void => { algorithmTimers.forEach((timer) => clearTimeout(timer)); algorithmTimers = [] }
  const clearAlgorithm = (): void => {
    stopAlgorithm()
    marked.clear()
    drawMarks()
    if (algorithm.get().marked) { algorithm.set({}) }
  }
  const shownGraph = (): GraphInput => {
    const nodes = records().filter((record) => layers.visibleNode(record)).map((record) => record.id)
    const shown = new Set(nodes)
    return { nodes, edges: links().filter((link) => shown.has(link.source) && shown.has(link.target)).map((link) => ({ source: link.source, target: link.target })) }
  }
  const play = (waves: Array<Array<{ edge?: Edge, node?: string, label: string }>>, kind: string, note: string): void => {
    clearAlgorithm()
    algorithm.set({ marked: note })
    waves.forEach((wave, i) => algorithmTimers.push(setTimeout(() => {
      wave.forEach(({ edge, node, label }) => {
        const at = new Date().toISOString(), id = `algorithm-${++algorithmCount}`
        const activity = edge ? { id, at, kind, source: edge.source, target: edge.target, label } : { id, at, kind, node: node as string, label }
        renderer.emitActivity(activity)
        log.activity(activity)
        marked.add({ edge, node })
      })
      drawMarks()
    }, i * ALGORITHM_WAVE_MS)))
    status.notify('info', note)
  }
  const runAlgorithm = (kind: 'breadthFirst' | 'shortestPath' | 'spanningTree'): void => {
    const graph = shownGraph()
    const selected = selection.state.selected
    const start = selected && isNodeRef(selected) ? selected.node : undefined
    if (kind !== 'spanningTree' && (!start || !graph.nodes.includes(start))) { status.notify('warning', 'Select a node to start from.'); return }
    if (kind === 'breadthFirst') {
      const order = breadthFirst(graph, start as string)
      const depth = order.length ? order[order.length - 1].depth : 0
      const drawn = order.slice(0, ALGORITHM_MAX_MARKS)
      const waves = Array.from({ length: depth + 1 }, (_v, d) => drawn.filter((v) => v.depth === d).map((v) => ({ edge: v.via, node: v.node, label: `Reached ${titleOf({ node: v.node })}, ${v.depth} ${v.depth === 1 ? 'edge' : 'edges'} from ${titleOf({ node: start as string })}` })))
      play(waves, 'SearchReached', `Breadth-first search from ${titleOf({ node: start as string })} reached ${order.length} of the ${graph.nodes.length} nodes shown, the farthest ${depth} ${depth === 1 ? 'edge' : 'edges'} away${order.length > ALGORITHM_MAX_MARKS ? `; the first ${ALGORITHM_MAX_MARKS} are marked` : ''}.`)
      return
    }
    if (kind === 'shortestPath') {
      const paths = shortestPaths(graph, start as string)
      let far = start as string
      paths.distance.forEach((d, node) => { if (d > (paths.distance.get(far) ?? 0)) { far = node } })
      const path = pathTo(paths, start as string, far)
      play(path.map((edge, i) => [{ edge, label: `Step ${i + 1} of ${path.length} on the shortest path from ${titleOf({ node: start as string })} to ${titleOf({ node: far })}` }]), 'OnShortestPath',
        `The shortest path from ${titleOf({ node: start as string })} to the node farthest from it, ${titleOf({ node: far })}, takes ${path.length} ${path.length === 1 ? 'edge' : 'edges'}. Every edge counts 1, since no relation declares a weight.`)
      return
    }
    const forest = spanningForest(graph)
    const marks = forest.edges.slice(0, ALGORITHM_MAX_MARKS)
    const waves: Array<Array<{ edge: Edge, label: string }>> = []
    for (let i = 0; i < marks.length; i += 25) { waves.push(marks.slice(i, i + 25).map((edge) => ({ edge, label: 'In the spanning tree' }))) }
    play(waves, 'InSpanningTree', `A spanning tree joins the ${graph.nodes.length} nodes shown with ${forest.edges.length} edges, in ${forest.pieces} ${forest.pieces === 1 ? 'piece' : 'pieces'}${forest.edges.length > ALGORITHM_MAX_MARKS ? `; the first ${ALGORITHM_MAX_MARKS} are marked` : ''}. Every edge counts 1, so any spanning tree is a minimum one.`)
  }

  const inputs = (): DetailsInputs => ({
    reader: renderer,
    log,
    semantics: semantics.get(),
    source: status.state.title,
    swatch,
    actions: (ref, record) => availableActions(semantics.get().context?.intents, ref, record).filter((action) => action.effect === 'navigate' || askable(ref)),
    withheld: (entity) => {
      const request = status.state.request
      return request ? withheld[request.oracle]?.[request.context]?.[entity] : undefined
    },
  })
  const titleOf = (ref: EntityRef): string => {
    const title = (id: string): string => renderer.record(id)?.label || id
    return isNodeRef(ref) ? title(ref.node) : `${title(ref.link.source)} → ${title(ref.link.target)}`
  }
  // Whole-scene summaries are rebuilt once per change of the scene, the log or the meaning, however many panels
  // render them.
  const summaries = new Map<string, { version: string, value: unknown }>()
  let meaningVersion = 0, layersVersion = 0
  const remember = <T>(name: string, build: () => T, readsLog: boolean = true): T => {
    const version = `${counts.get().version}:${readsLog ? log.store.get().version : '-'}:${meaningVersion}:${layersVersion}`
    const cached = summaries.get(name)
    if (cached && cached.version === version && cached.value !== undefined) { return cached.value as T }
    const value = build()
    summaries.set(name, { version, value })
    return value
  }
  const inspector: Inspector = {
    details: (ref, previous) => buildDetails(ref, inputs(), previous),
    hover: (ref) => buildHoverSummary(ref, inputs()),
    overview: () => remember('overview', () => buildOverview(inputs())),
    legend: () => remember('legend', () => {
      const meaning = semantics.get()
      const health = meaning.declaresHealth ? buildOverview(inputs()).health : undefined
      const errorsDeclared = (meaning.context?.kinds?.activity || []).some((kind) => kind.outcome === 'error')
      const warnings = (meaning.context?.kinds?.activity || []).some((kind) => kind.outcome === 'warning')
      const sound = soundSection(meaning, (meaning.context?.kinds?.activity || []).map((kind) => kind.kind))
      return [...legendFromGrammar(meaning, records(), health, { warning: warnings, error: errorsDeclared }), ...(sound ? [sound] : [])]
    }, false),
    layers: () => remember('layers', () => layers.rows({
      nodes: records(),
      links: links(),
      kindLabel: (kind) => semantics.get().kindLabel(kind || undefined, true),
      swatch: (node) => swatch(node as Parameters<SceneEncoding['node']>[0]),
    }), false),
    step: (by) => selection.step(nodeOrder(inputs(), (node) => layers.visibleNode(renderer.record(node.id) ?? {})), by),
    title: titleOf,
  }

  const refreshCredits = (): void => {
    const next = creditsOf(inspector.layers().filter((row) => row.band !== 'foundation' || drawnFoundation.has(row.id)))
    if (next.join('\n') !== credits.get().join('\n')) { credits.set(next) }
  }
  const refreshDerived = (): void => {
    const position = (id: string): [number, number, number] | undefined => {
      const at = renderer.node(id)?.position()
      return at ? [at.x, at.y, at.z] : undefined
    }
    renderer.setReference(derivedGeometry(currentView?.space, layers.derived(), records(), (node) => layers.visibleNode(node), position), 'derived')
  }
  const look = { visible: (id: string) => layers.isVisible(id), opacity: (id: string) => layers.opacity(id) }
  const saveThrottle = createThrottle(() => { if (contextKey) { memory.save(contextKey, { view: currentView?.id, layers: layers.state.state }) } }, 300)
  const offLayers = layers.subscribe(() => {
    layersVersion++
    void foundation.setLook(look)
    refreshDerived()
    refreshCredits()
    saveThrottle.mark()
  })
  const offCounts = counts.subscribe(() => {
    refreshDerived()
    refreshCredits()
  })
  const bearingTimer = setInterval(() => {
    const pose = views.get().compass && currentView ? scene.cameraPose() : undefined
    const north = pose && currentView ? northBearing(currentView.space, pose) : undefined
    bearing.set(north === undefined ? undefined : Math.round(north))
  }, BEARING_MS)
  const offRoom = room.onChange((state) => presence.set({ room: state.room, people: state.room ? state.participants.length + 1 : 0 }))
  const immersive = createStore<boolean>(false)
  const offImmersive = scene.onImmersiveChange((value) => immersive.set(value))
  const logTimer = setInterval(() => log.tick(), LOG_TICK_MS)
  const transitionTimer = setInterval(() => {
    transitions.due().forEach((activity) => {
      renderer.emitActivity(activity)
      log.activity(activity)
      heard(activity)
    })
    audio.running(renderer.audioState)
    const due = audio.canRepeat ? acknowledgement.due() : undefined
    if (due && !renderer.replayCue(due.id)) { acknowledgement.gone(due.id) }
  }, TRANSITION_TICK_MS)
  // Browsers start audio only after a gesture, so the first one anywhere on the page starts it.
  const startAudio = (): void => { if (renderer.audioState === 'suspended') { renderer.resumeAudio() } }
  window.addEventListener('pointerdown', startAudio)
  window.addEventListener('keydown', startAudio)
  let disconnected = false
  const onDisconnect = (): void => { disconnected = true; playSystem('disconnected') }
  const onConnect = (): void => { if (disconnected) { disconnected = false; playSystem('reconnected') } }
  socket.on('disconnect', onDisconnect)
  socket.on('connect', onConnect)
  const layoutTimer = setInterval(() => {
    if (followsLayout(layers.derived())) { refreshDerived() }
    if (algorithm.get().marked) { drawMarks() }
  }, LAYOUT_FOLLOW_MS)
  const offSettled = renderer.on('settled', () => {
    if (followsLayout(layers.derived())) { refreshDerived() }
    if (algorithm.get().marked) { drawMarks() }
  })

  const readOracles = async (startup: boolean = false): Promise<void> => {
    let assets: Asset[]
    ;({ manifests, withheld, ontology, assets } = await (startup ? feeds.startupOracles() : feeds.fetchOracles()))
    catalogue = new Map(assets.map((asset) => [asset.id, asset]))
  }

  // A context missing from the manifests read so far may belong to a source that came up since, so they are read again.
  const contextFor = async (request: OpenFeedRequest): Promise<ManifestContext | undefined> => {
    let context = findContext(manifests, request)
    if (!context) {
      await readOracles()
      context = findContext(manifests, request)
    }
    return context
  }

  let currentView: ViewSpec | undefined
  let viewList: ViewSpec[] = []
  let declaredViews: ViewSpec[] = []
  // Spaces fitted to what was shown when they were earned, per context, so later data never rescales them.
  let heldSpaces = new Map<string, ViewSpec>()

  // Spaces the data has earned, with the context's own views patched over them by id. The current view stays.
  const earn = (): void => {
    const shown = [...renderer.nodes()].flatMap((handle) => { const record = renderer.record(handle.id); return record ? [semantics.get().coordinatesOf(record)] : [] })
    const relations = (semantics.get().context?.kinds?.link ?? []).map((kind) => kind.kind)
    const next = mergeById(earnedViews(shown, undefined, heldSpaces, relations), declaredViews, patchView) as ViewSpec[]
    if (next.map((v) => v.id).join() === viewList.map((v) => v.id).join()) { return }
    viewList = next
    views.set({ ...views.get(), options: viewList.map(({ id, label }) => ({ id, label })) })
  }
  const earnThrottle = createThrottle(earn, 500)
  let contextKey: string | undefined

  const setupFor = (context: ManifestContext | undefined, meaning: Semantics, view: ViewSpec | undefined): LayerSetup => ({
    nodeKinds: (context?.kinds?.node ?? []).map((k) => {
      const type = entityType(meaning.ontology, k.kind)
      return { kind: k.kind, label: type?.layer?.label ?? meaning.kindLabel(k.kind, true), hidden: type?.layer?.hidden ?? k.hidden }
    }),
    linkKinds: (context?.kinds?.link ?? []).map((k) => ({ kind: k.kind, label: k.label ?? k.kind, hidden: relationType(meaning.ontology, k.kind)?.display === 'never' })),
    layers: view?.layers,
    foundation: foundationLayers(view, catalogue),
  })

  const locks = new Map<string, boolean>()
  const lockedIn = (view: ViewSpec): boolean => locks.get(view.id) ?? view.navigation?.desktop === 'orbit'

  // After bodies travel to a view the viewer chose, the camera turns to the one they had selected, so they keep it.
  let followTimer: ReturnType<typeof setTimeout> | undefined
  const followSelection = (): void => {
    if (followTimer !== undefined) { clearTimeout(followTimer) }
    followTimer = setTimeout(() => {
      followTimer = undefined
      const selected = selection.state.selected
      if (selected && isNodeRef(selected) && exists(selected)) { scene.focusNodeByRef(selected.node) }
    }, TRAVEL_MS)
  }

  let cancelFit: (() => void) | undefined
  // Long enough to read as the camera easing in, not a jump.
  const FIT_TRAVEL_MS: number = 1200
  const framed = () => records().filter((record) => layers.visibleNode(record)).flatMap((record) => {
    const handle = renderer.node(record.id), at = handle?.position()
    return handle && at ? [{ position: [at.x, at.y, at.z] as [number, number, number], radius: handle.radius() }] : []
  })

  const useView = (view: ViewSpec | undefined, state?: LayerState, travel: boolean = false): void => {
    currentView = view
    cancelFit?.()
    cancelFit = undefined
    layers.configure(setupFor(semantics.get().context, semantics.get(), view), state)
    space.setView(view, { travel })
    if (travel) { followSelection() }
    void foundation.setView(view)
    void foundation.setLook(look)
    refreshDerived()
    const locked = view ? lockedIn(view) : undefined
    views.set({ options: viewList.map(({ id, label }) => ({ id, label })), current: view?.id, compass: view?.space.system === 'spherical', scale: axisKeyOf(view), locked })
    const navigation = view
      ? { desktop: locked ? 'orbit' as const : 'fly' as const, home: desktopHome(view, undefined, scene.visibleAspect()), headset: view.navigation?.headset ?? 'fly' as const, frame: headsetTransform(view) }
      : { desktop: 'fly' as const, headset: 'fly' as const }
    scene.setNavigation(navigation)
    // A space pinned to its extent is framed by its home already, so nothing waits for the layout.
    if (!view || (view.home?.desktop === 'fit' && !pinnedToExtent(view.space))) {
      cancelFit = fitOnce({
        onSettled: (listener) => renderer.on('settled', listener),
        onLoaded: (listener) => renderer.on('loaded', listener),
        onInput: (listener) => scene.onCameraInput(listener),
        pose: () => fitPose(framed(), undefined, scene.visibleAspect()),
        apply: (home, move) => {
          scene.setHome(home)
          if (move) { scene.travelTo(home, FIT_TRAVEL_MS) }
        },
        drawn: () => records().length > 0,
      })
    }
    meaningVersion++
  }

  const setLocked = (locked: boolean): void => {
    if (!currentView || lockedIn(currentView) === locked) { return }
    locks.set(currentView.id, locked)
    views.set({ ...views.get(), locked })
    scene.switchDesktopNavigation(locked ? 'orbit' : 'fly')
  }

  const switchView = (id: string): void => {
    const view = viewList.find((candidate) => candidate.id === id)
    if (!view || view === currentView) { return }
    useView(view, undefined, true)
    saveThrottle.mark()
  }

  // The deployment's ontology, with what this viewer's own sources propose beneath it.
  let proposals: Ontology[] = []
  const viewerOntology = (): Ontology | undefined => withProposals(ontology, proposals)
  let currentContext: ManifestContext | undefined
  let currentSource: string | undefined

  const refreshMeaning = (): void => {
    const meaning = new Semantics(currentContext, viewerOntology(), currentSource)
    encoding = scene.setEncoding(meaning)
    semantics.set(meaning)
    meaningVersion++
    earnThrottle.mark()
  }

  const offProposals = composition.store.subscribe((state) => {
    const next = state.proposals ?? []
    if (next.length === proposals.length && next.every((p, i) => p === proposals[i])) { return }
    proposals = next
    refreshMeaning()
  })

  const useContext = (context: ManifestContext | undefined, request?: OpenFeedRequest): void => {
    currentContext = context
    currentSource = request?.oracle
    const meaning = new Semantics(context, viewerOntology(), currentSource)
    encoding = scene.setEncoding(meaning)
    contextKey = request ? keyOf(request) : undefined
    declaredViews = viewsOf(context).map((view) => groundColours(view, (role) => DEFAULT_THEME.has(role) ? DEFAULT_THEME.hex(role) : undefined))
    viewList = declaredViews
    heldSpaces = new Map()
    locks.clear()
    const saved = contextKey ? memory.load(contextKey) : {}
    semantics.set(meaning)
    useView(chooseView(viewList, search, saved.view), saved.layers ?? { visible: {}, opacity: {}, min: {} })
    meaningVersion++
    log.setErrorTest((activity) => meaning.outcomeOf(activity) === 'error')
    log.setRetention(ontology)
    countThrottle.mark()
  }

  const applyEncodingFor = async (request: OpenFeedRequest): Promise<void> => {
    try {
      useContext(await contextFor(request), request)
    } catch (err) {
      console.warn('EventsGraph | could not read the oracle manifests', err)
      if (err instanceof ContractMismatch) { status.notify('error', err.message) }
      useContext(undefined)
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
    clearAlgorithm()
    selection.reset()
    filter.reset()
    log.reset()
    transitions.reset()
    acknowledgement.reset()
    firstSnapshotPending = true
    actionClient.reset()
    form.close()
    placementSeed = keyOf(request)
    scene.clear().showLoader()
    const answer = await feeds.open(request)
    if (lastRequest === request) { status.opened(answer) }
    if (!answer.ok) { scene.hideLoader() }
    return answer
  }

  const navigate = (url: string): void => {
    if (!/^https?:\/\//i.test(url)) { return }
    window.open(url, '_blank', 'noopener,noreferrer')
  }

  const resolveNode: SceneCommands['resolveNode'] = (nameOrId) => {
    if (renderer.record(nameOrId)) { return { ok: true, ref: { node: nameOrId } } }
    const wanted = nameOrId.toLowerCase()
    const matches = [...renderer.nodes()].filter((handle) => handle.label?.toLowerCase() === wanted)
    if (matches.length > 1) { return { ok: false, reason: `${matches.length} nodes are labelled ${nameOrId}; use an id` } }
    return matches.length ? { ok: true, ref: { node: matches[0].id } } : { ok: false, reason: `no node ${nameOrId} in the scene` }
  }
  const commands: SceneCommands = {
    resolveNode,
    exists,
    focus: (ref) => {
      if (isNodeRef(ref)) { return scene.focusNodeByRef(ref.node) }
      if (!exists(ref)) { return { ok: false, reason: `no link ${refName(ref)} in the scene` } }
      selection.select(ref, { details: true })
      return { ok: true, link: ref.link }
    },
    filterKinds: (kinds) => scene.setKindFilter(kinds),
    chooseView: (id) => {
      if (!viewList.some((view) => view.id === id)) { return { ok: false, reason: viewList.length ? `no view ${id}; the views are ${viewList.map((view) => view.id).join(', ')}` : 'this context has no views to choose from' } }
      switchView(id)
      return { ok: true, view: id }
    },
    setLayers: (change) => {
      const known = new Set([...layers.state.specs.map((spec) => spec.id), ...layers.state.foundation.map((entry) => entry.id)])
      const named = [...(change.show ?? []), ...(change.hide ?? []), ...(change.solo ? [change.solo] : [])]
      const missing = named.filter((id) => !known.has(id))
      ;(change.show ?? []).filter((id) => known.has(id)).forEach((id) => layers.setVisible(id, true))
      ;(change.hide ?? []).filter((id) => known.has(id)).forEach((id) => layers.setVisible(id, false))
      if (change.solo && known.has(change.solo)) { layers.solo(change.solo) }
      return missing.length ? { ok: false, reason: `no layer ${missing.join(', ')}; the layers are ${[...known].join(', ')}` } : { ok: true, layers: named }
    },
    home: () => { scene.home() },
    camera: () => {
      const pose = scene.cameraPose()
      if (!pose) { return undefined }
      const bounds = cameraBounds(currentView, framed())
      const round = (point: [number, number, number]): [number, number, number] => point.map((v) => Math.round(v * 100) / 100) as [number, number, number]
      return { position: round(pose.position), forward: round(pose.forward), ...(bounds ? { bounds: { centre: round(bounds.centre), radius: Math.round(bounds.radius * 100) / 100 } } : {}) }
    },
    setCamera: (pose) => {
      const bounds = cameraBounds(currentView, framed())
      if (!bounds) { return { ok: false, reason: 'nothing is drawn yet, so there is nowhere to point the camera' } }
      const placed = clampCamera(pose, bounds)
      if (!scene.lookFrom(placed)) { return { ok: false, reason: 'the viewer is in a headset, where their head is the camera' } }
      return { ok: true, position: placed.position, target: placed.target, clamped: placed.position.some((v, i) => v !== pose.position[i]) || placed.target.some((v, i) => v !== pose.target[i]) }
    },
    describeScene: (options) => {
      const overview = inspector.overview()
      return {
        ...scene.describeScene(options),
        view: currentView?.id ?? null,
        views: views.get().options,
        layers: layers.state.specs.map((spec) => ({ id: spec.id, label: spec.label, visible: layers.isVisible(spec.id) })),
        health: overview.health,
        worst: overview.worst.map((entry) => ({ id: refName(entry.ref), title: entry.title, errors60s: entry.errors60s, ...(entry.health ? { health: entry.health } : {}) })),
      }
    },
    details: (ref) => exists(ref) ? inspector.details(ref) : undefined,
    find: (query, limit) => find(renderer, query, limit),
    queryScene: (query) => queryScene(renderer, semantics.get(), query),
    events: (query) => log.query(query),
    snapshot: () => ({ selected: selection.state.selected, details: selection.state.details, layers: layers.state.state, view: currentView?.id }),
    restore: (snapshot) => {
      if (snapshot.view && snapshot.view !== currentView?.id) { switchView(snapshot.view) }
      layers.restore(snapshot.layers)
      if (snapshot.selected && exists(snapshot.selected)) { selection.select(snapshot.selected, { details: snapshot.details }) } else { selection.clear() }
    },
  }

  const headset = new HeadsetController({
    renderer,
    selection,
    changes: counts,
    actions,
    details: (ref) => inspector.details(ref),
    hover: (ref) => inspector.hover(ref),
    step: (by) => inspector.step(by),
    navigate,
    isImmersive: () => scene.isImmersive,
    camera: () => scene.camera,
    rig: () => scene.cameraGroup,
    world: () => scene.scene,
    layers: {
      rows: () => layerRows(inspector.layers(), views.get(), credits.get(), { ...audio.state, waiting: acknowledgement.waiting.length }, actions.scene()),
      run: (command) => {
        if (command.kind === 'show') { layers.setVisible(command.id, command.visible) }
        if (command.kind === 'solo') { layers.solo(command.id ?? layers.state.state.solo) }
        if (command.kind === 'minimum') { layers.setMinimum(command.id, command.value) }
        if (command.kind === 'view') { switchView(command.id) }
        if (command.kind === 'home') { scene.home() }
        if (command.kind === 'acknowledge') { acknowledgement.acknowledgeAll() }
        if (command.kind === 'scene') { void actions.runScene(command.intent, command.params) }
        if (command.kind === 'sound') {
          renderer.resumeAudio()
          if (command.muted !== undefined) { audio.setMuted(command.muted) }
          if (command.majorOnly !== undefined) { audio.setMajorOnly(command.majorOnly) }
          if (command.background !== undefined) { audio.setBackground(command.background) }
        }
      },
      subscribe: (listener) => {
        const offs = [layers.subscribe(listener), views.subscribe(listener), credits.subscribe(listener), audio.store.subscribe(listener), acknowledgement.store.subscribe(listener), semantics.subscribe(listener)]
        return () => offs.forEach((off) => off())
      },
    },
    onMenu: (listener) => scene.onMenuButton(listener),
  })
  scene.attachHeadset(headset)

  const openFor = (request: OpenFeedRequest): Promise<OpenFeedAnswer> => {
    onShowRequest?.(request)
    return open(request)
  }

  const agent = agentAllowed ? new AgentControl(socket, commands, openFor).start() : undefined

  // A lesson's steps apply once its context is open and drawn, so they find the views and nodes they name.
  const LESSON_OPEN_WAIT_MS = 15000
  const openForLesson = async (request: OpenFeedRequest): Promise<OpenFeedAnswer> => {
    const key = keyOf(request)
    let offLoaded = (): void => {}
    const drawn = new Promise<void>((resolve) => { offLoaded = renderer.on('loaded', () => resolve()) })
    const answer = await openFor(request)
    if (!answer.ok) { offLoaded(); return answer }
    const started = Date.now()
    await Promise.race([drawn, new Promise<void>((resolve) => setTimeout(resolve, LESSON_OPEN_WAIT_MS))])
    offLoaded()
    while (contextKey !== key && Date.now() - started < LESSON_OPEN_WAIT_MS) { await new Promise((resolve) => setTimeout(resolve, 50)) }
    return answer
  }
  const axisValueOf = (node: string, axis: string): number | undefined => {
    const record = renderer.record(node), space = currentView?.space
    const spec = space?.system === 'cartesian' && (axis === 'x' || axis === 'y' || axis === 'z') ? space[axis]
      : space?.system === 'polar' && (axis === 'radius' || axis === 'angle') ? space[axis] : undefined
    if (!record || !spec) { return undefined }
    const value = spec.coordinate ? semantics.get().coordinatesOf(record)[spec.coordinate] : Number(record.attrs?.[spec.property as string])
    return value !== undefined && Number.isFinite(value) ? value : undefined
  }
  const lessons = new LessonRunner({
    open: openForLesson,
    commands,
    runIntent: async (intent, target, params) => {
      const feed = feeds.current
      if (!feed) { return { ok: false, reason: 'no feed is open' } }
      if (intentOf(intent)?.effect === 'write') { return { ok: false, reason: `${intent} is a write, and lessons never run writes` } }
      const answer = await runIntent({ feed, intent, target: target === 'scene' ? { scene: true } : isNodeRef(target) ? { node: target.node } : { link: { ...target.link } }, params }, 'lesson')
      if (!answer.ok) { return answer }
      // The operator may treat a declared read as a write: the server then asks for a confirmation a lesson never gives.
      if (answer.result.type === 'confirm') { waiting = undefined; feeds.cancelIntent(answer.result.token); return { ok: false, reason: `${intent} is a write, and lessons never run writes` } }
      if (answer.result.type === 'details') { return { ok: true, details: answer.result.details } }
      if (answer.result.type === 'delta') { return { ok: true, text: `${answer.result.changed} changes added to the scene` } }
      return { ok: true, text: answer.result.text }
    },
    valueOf: (node, axis) => axisValueOf(node, axis),
    describe: (axis, predicted, answer, tolerance, node) => {
      const record = renderer.record(node)
      const alike = record ? records().filter((other) => other.kind === record.kind).flatMap((other) => {
        const value = axisValueOf(other.id, axis)
        return value === undefined ? [] : [{ name: other.label || other.id, value }]
      }) : []
      return predictionTerms(axisWriting(currentView?.space, currentView?.foundation, axis), predicted, answer, tolerance, record?.label || node, alike)
    },
    clearSelection: () => selection.clear(),
    showPrediction: (result, node) => showPrediction(result, node),
    count: (kind) => queryScene(renderer, semantics.get(), { kind, limit: 1 }).total,
    kindLabel: (kind) => semantics.get().kindLabel(kind, true).toLowerCase(),
    now: () => Date.now(),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  })
  void fetchLessons().then((offered) => lessons.offer(offered))

  const starting = createStore<StartHere | undefined>(undefined)
  void Promise.all([fetchFeatured(), startupManifests()])
    .then(([featured, served]) => starting.set(startHere(featured, served)))
    .catch((err) => console.warn('EventsGraph | could not read what the server features', err))

  const mode = createStore<InteractionMode>(InteractionModeManager.mode)
  const onMode = (next: InteractionMode): void => mode.set(next)
  InteractionModeManager.onModeChange(onMode)
  const movement = createStore(scene.movement)
  const offMovement = scene.onMovement((text) => movement.set(text))

  // A prediction is the viewer's own mark: drawn as reference geometry in the focus colour, never data, and checked as
  // the viewer's own occurrence, through the same path as the viewer's derived changes of health.
  let predictionMark: ReferenceItem[] = []
  let predictionCount = 0
  const mark = (id: string, at: [number, number, number], text: string): ReferenceItem[] => {
    const size = 6, [x, y, z] = at
    return [
      { id: `${id}:cross`, kind: 'lines', segments: new Float32Array([x - size, y, z, x + size, y, z, x, y - size, z, x, y + size, z, x, y, z - size, x, y, z + size]), color: DEFAULT_THEME.linear('focus'), opacity: 1 },
      { id: `${id}:label`, kind: 'labels', labels: [{ text, position: [x, y + 2 * size, z] }], color: DEFAULT_THEME.hex('focus') },
    ]
  }
  const showPrediction = (result: PredictionResult | undefined, node?: string): void => {
    if (!result || !node) { predictionMark = []; renderer.setReference([], 'prediction'); return }
    const at = renderer.node(node)?.position()
    renderer.setReference([...predictionMark, ...(at ? mark('answer', [at.x, at.y, at.z], 'Answer') : [])], 'prediction')
    const activity = predictionActivity(result, node, `prediction-${++predictionCount}`, Date.now())
    renderer.emitActivity(activity)
    log.activity(activity)
    heard(activity)
  }
  const raycaster = new Raycaster()
  const onPredictClick = (event: MouseEvent): void => {
    const predicting = lessons.state.phase === 'predicting' ? lessons.state.predicting : undefined
    if (!predicting || !currentView) { return }
    const plane = flatPlane(currentView.space)
    if (!plane) { status.notify('warning', 'A prediction needs a flat view: a plane or a disc.'); return }
    const rect = element.getBoundingClientRect()
    raycaster.setFromCamera(new Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1), scene.camera)
    const point = renderer.pickPlane(raycaster.ray, plane)
    const value = point ? unplace(currentView.space, point)[predicting.axis as 'x'] : undefined
    if (!point || value === undefined) { status.notify('warning', 'Place the prediction inside the view.'); return }
    predictionMark = mark('predicted', point, 'Your prediction')
    renderer.setReference(predictionMark, 'prediction')
    lessons.predicted(value)
  }
  element.addEventListener('click', onPredictClick)

  const assistant = __ENABLE_ASSISTANT__ ? createAssistant({
    commands,
    directory: new ProviderDirectory(credentialStore()).add(proxyProvider(socket)),
    open: openFor,
    runIntent: (request) => runIntent(request, 'assistant'),
    settle: (confirm, label) => actionClient.settle(confirm, label, 'assistant'),
    cancel: (token) => { waiting = undefined; feeds.cancelIntent(token) },
    feed: () => feeds.current,
    manifests: () => manifests,
    contextKey: () => contextKey,
    title: () => status.state.title ? `${status.state.title.oracle}: ${status.state.title.context}` : '',
    semantics: () => semantics.get(),
    views: () => views.get(),
    overview: () => inspector.overview(),
    legend: () => inspector.legend(),
    selected: () => selection.state.selected,
    details: (ref) => inspector.details(ref),
    entityTitle: titleOf,
    kindsOff: () => [...new Set([...renderer.nodes()].map((node) => node.kind ?? ''))].filter((kind) => kind && !layers.isVisible(typeLayer(kind))),
    activity: (ref) => Object.values(log.entity(refKey(ref)).counts).reduce((sum, count) => sum + count, 0),
    rate: () => ({ rate: log.store.get().rate, errors60s: log.store.get().errors60s }),
    onContext: (listener) => semantics.subscribe(listener),
  }) : undefined
  // The assistant offers sources before any feed is open, when nothing else has read them yet.
  if (assistant && !manifests.length) {
    readOracles(true).catch((err) => console.warn('EventsGraph | could not read the oracle manifests', err))
  }

  // ?room=<name>&name=<display name> joins a room once the scene exists.
  const query = new URLSearchParams(search)
  const roomName = query.get('room')
  if (roomName && offers.rooms) { void room.join(roomName, query.get('name') || undefined) }

  const linked = openFromQuery(search)
  if (linked) { onShowRequest?.(linked) }

  void operator.resume()

  const benchParams = parseBenchParams(search)
  if (benchParams) { startBenchmark(scene, benchParams) }
  const perfSeconds = benchParams ? undefined : parsePerfSeconds(search)
  const perf = perfSeconds ? startSessionSampler(scene, () => ({ context: contextKey, view: currentView?.id, nodes: renderer.size, links: renderer.stats().links }), perfSeconds) : undefined
  const unobservePerf = perf ? scene.observeFeed({ onMessage: (message) => { if (message.type === 'snapshot') { perf.snapshot() } } }) : undefined

  return {
    scene, feeds, composition, room, selection, filter, layers, views, bearing, operator, semantics, inspector, actions, status, log, counts, presence, credits, immersive, agentAllowed, about, open, assistant, lessons,
    audio, acknowledgement,
    playCue: (cue): void => {
      renderer.resumeAudio()
      playMeaning(cue, 1, 'legend')
    },
    resumeAudio: (): void => { renderer.resumeAudio() },
    navigate,
    retry: (): void => { if (lastRequest) { void open(lastRequest) } },
    chooseView: switchView,
    setLocked,
    home: (): void => { scene.home() },
    setUncovered: (from, to): void => { scene.setUncovered(from, to) },
    gaze: () => scene.gazeOnPage(),
    find: (query) => find(renderer, query),
    useHud: (): void => { InteractionModeManager.enterHudMode() },
    hudActive: (): boolean => InteractionModeManager.mode === 'hud',
    mode,
    movement,
    startHere: starting,
    start: (): void => {
      const first = starting.get()
      if (first) { void openFor(first.request) }
    },
    useScene: (): void => {
      InteractionModeManager.enterSceneFocus()
      FocusManager.restoreSceneFocus()
    },
    dispose: (): void => {
      clearInterval(logTimer)
      clearInterval(transitionTimer)
      if (followTimer !== undefined) { clearTimeout(followTimer) }
      element.removeEventListener('click', onPredictClick)
      stopAlgorithm()
      InteractionModeManager.offModeChange(onMode)
      offMovement()
      window.removeEventListener('pointerdown', startAudio)
      window.removeEventListener('keydown', startAudio)
      socket.off('disconnect', onDisconnect)
      socket.off('connect', onConnect)
      offAcknowledge()
      clearInterval(layoutTimer)
      offSettled()
      cancelFit?.()
      clearInterval(bearingTimer)
      offLayers()
      offCounts()
      saveThrottle.dispose()
      scene.attachHeadset(undefined)
      headset.dispose()
      countThrottle.dispose()
      offScene.forEach((off) => off())
      offProposals()
      space.dispose()
      offRoom()
      offImmersive()
      unobserve()
      unobservePerf?.()
      status.dispose()
      log.dispose()
      agent?.dispose()
      lessons.stop()
      assistant?.dispose()
      bridge.dispose()
      composition.dispose()
      feeds.dispose()
    },
  }
}
