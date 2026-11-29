import { OpenFeedAnswer, OpenFeedRequest } from '../../contract'
import type RoomClient from '../room/RoomClient'
import EventLog from '../viewmodel/EventLog'
import FeedStatus from '../viewmodel/FeedStatus'
import Selection from '../viewmodel/Selection'
import ViewFilter from '../viewmodel/ViewFilter'
import Semantics from '../viewmodel/Semantics'
import { EntityDetails, HoverSummary, Overview } from '../viewmodel/EntityDetails'
import { LegendSection } from '../viewmodel/legend'
import { EntityRef } from '../viewmodel/refs'
import { FindResult } from '../viewmodel/find'
import { ActionsState } from '../viewmodel/actions'
import { DetailsDocument } from '../../contract'
import { Store } from '../viewmodel/store'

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
  run(action: string, ref: EntityRef): Promise<DetailsDocument | undefined>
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
  semantics: Store<Semantics>
  inspector: Inspector
  actions: ViewerActions
  counts: Store<SceneCounts>
  presence: Store<Presence>
  // Credit lines of the foundation assets on show.
  credits: Store<string[]>
  room: RoomClient
  agentAllowed: boolean
  open(request: OpenFeedRequest): Promise<OpenFeedAnswer>
  // Opens a node or link url in a new tab; anything but http(s) is refused.
  navigate(url: string): void
  retry(): void
  find(query: string): FindResult[]
  // Frees the pointer for the HUD, or gives it back to the scene.
  useHud(): void
  useScene(): void
  hudActive(): boolean
}
