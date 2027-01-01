import { OpenFeedAnswer, OpenFeedRequest } from '../../contract'
import type RoomClient from '../room/RoomClient'
import EventLog from '../viewmodel/EventLog'
import FeedStatus from '../viewmodel/FeedStatus'
import Selection from '../viewmodel/Selection'
import ViewFilter from '../viewmodel/ViewFilter'
import Layers, { LayerRow } from '../viewmodel/Layers'
import OperatorConsole from '../viewmodel/operator'
import { ViewsState } from '../viewmodel/views'
import Semantics from '../viewmodel/Semantics'
import { EntityDetails, HoverSummary, Overview } from '../viewmodel/EntityDetails'
import { LegendSection } from '../viewmodel/legend'
import { EntityRef } from '../viewmodel/refs'
import { FindResult } from '../viewmodel/find'
import { ActionsState, SceneAction } from '../viewmodel/actions'
import type IntentForm from '../viewmodel/intentForm'
import { DetailsDocument } from '../../contract'
import { Store } from '../viewmodel/store'
import { CompositionControls } from '../viewmodel/composition'
import type { AssistantControls } from '../viewmodel/assistant/controls'
import type AudioControls from '../viewmodel/AudioControls'
import type Acknowledgement from '../viewmodel/Acknowledgement'
import type { Occurrence } from '../viewmodel/expression/lexicon'
import type LessonRunner from '../viewmodel/Lesson'
import type { StartHere } from '../viewmodel/startHere'

export type AlgorithmKind = 'breadthFirst' | 'shortestPath' | 'spanningTree'

export interface AlgorithmState {
  marked?: string
}

export interface SceneCounts {
  nodes: number
  links: number
  // Rises whenever the scene's contents change, at most four times a second.
  version: number
}

// Builds what the panels show from the scene, the log and the resolved meaning, on demand.
export interface Inspector {
  details(ref: EntityRef, previous?: EntityDetails): EntityDetails
  hover(ref: EntityRef): HoverSummary | undefined
  overview(): Overview
  legend(): LegendSection[]
  layers(): LayerRow[]
  // Previous and next: visible nodes by title.
  step(by: 1 | -1): void
  title(ref: EntityRef): string
}

export interface ViewerActions {
  store: Store<ActionsState>
  // Fetches the source's describe answer for an entity, if it declares one; cached per entity.
  describe(ref: EntityRef): void
  canDescribe(ref: EntityRef): boolean
  // Runs a read action; a details answer is returned, other answers become a note.
  run(action: string, ref: EntityRef, params?: Record<string, unknown>): Promise<DetailsDocument | undefined>
  // The open context's scene actions, and running one on the whole scene; its answer becomes a note.
  scene(): SceneAction[]
  runScene(intent: string, params: Record<string, unknown>): Promise<void>
  // A write waits in store.confirming until the person agrees or declines.
  agree(): void
  decline(): void
  // A read with parameters is filled in here first; submitting runs it, and a refusal stays on the form.
  form: IntentForm
  submitForm(): Promise<DetailsDocument | undefined>
  // A graph algorithm over what the viewer is shown, from the selected node where it needs a start, drawn as the
  // viewer's own occurrences.
  runAlgorithm(kind: AlgorithmKind): void
  // What the last algorithm found stays marked, and named here, until cleared.
  algorithm: Store<AlgorithmState>
  clearAlgorithm(): void
}

export interface Presence {
  room?: string
  // Including the viewer.
  people: number
}

// What renderers may use: view models and intents, never the scene or the feed themselves.
export interface Viewer {
  status: FeedStatus
  log: EventLog
  selection: Selection
  filter: ViewFilter
  layers: Layers
  views: Store<ViewsState>
  // Where north points on screen, in degrees clockwise from up, while the view has a north.
  bearing: Store<number | undefined>
  operator: OperatorConsole
  semantics: Store<Semantics>
  inspector: Inspector
  actions: ViewerActions
  counts: Store<SceneCounts>
  presence: Store<Presence>
  // Every credit owed by what is on show: sources and foundation assets.
  credits: Store<string[]>
  // True while the scene covers the page: an immersive session or A-Frame's fullscreen fallback.
  immersive: Store<boolean>
  room: RoomClient
  audio: AudioControls
  // Major occurrences waiting for this viewer.
  acknowledgement: Acknowledgement
  composition: CompositionControls
  // Absent when the build leaves the assistant out.
  assistant?: AssistantControls
  lessons: LessonRunner
  agentAllowed: boolean
  // What the page says about itself, where it is not a server's own.
  about?: { text: string, source: string }
  open(request: OpenFeedRequest): Promise<OpenFeedAnswer>
  // Opens a node or link url in a new tab; anything but http(s) is refused.
  navigate(url: string): void
  retry(): void
  chooseView(id: string): void
  // Overrides the current view's desktop navigation for this session: orbit when locked, fly when not.
  setLocked(locked: boolean): void
  home(): void
  // Page x from which and to which the HUD leaves the scene uncovered; the camera centres between them.
  setUncovered(from: number, to: number): void
  // Where the gaze reticle is on the page.
  gaze(): { x: number, y: number } | undefined
  find(query: string): FindResult[]
  // Frees the pointer for the HUD, or gives it back to the scene.
  useHud(): void
  useScene(): void
  hudActive(): boolean
  // Whether the mouse acts on the scene or the panels, and how to move while it acts on the scene.
  mode: Store<InteractionMode>
  movement: Store<string>
  // The context the server features first, for an empty screen to offer.
  startHere: Store<StartHere | undefined>
  start(): void
  // Plays a cue's meaning in a neutral voice, as the legend's example; starts audio, since it comes from a gesture.
  playCue(cue: Occurrence): void
  resumeAudio(): void
}
