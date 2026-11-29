import { OpenFeedAnswer, OpenFeedRequest } from '../../contract'
import type RoomClient from '../room/RoomClient'
import EventLog from '../viewmodel/EventLog'
import FeedStatus from '../viewmodel/FeedStatus'
import Selection from '../viewmodel/Selection'
import { FindResult } from '../viewmodel/find'
import { Store } from '../viewmodel/store'

export interface SceneCounts {
  nodes: number
  links: number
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
  counts: Store<SceneCounts>
  presence: Store<Presence>
  room: RoomClient
  agentAllowed: boolean
  open(request: OpenFeedRequest): Promise<OpenFeedAnswer>
  retry(): void
  find(query: string): FindResult[]
  // Frees the pointer for the HUD, or gives it back to the scene.
  useHud(): void
  useScene(): void
}
