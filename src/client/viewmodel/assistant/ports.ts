import type { ToolSpec } from '../../../contract/tools'
import type { ParamsSchema } from '../../../contract/params'
import type { ModelCapabilities, ModelEvent, ModelRequest } from '../../../contract/assistant'
import type { EntityDetails, Overview } from '../EntityDetails'
import type { LegendSection } from '../legend'
import type { EntityRef } from '../refs'
import type { SceneRow, ViewSnapshot } from '../sceneCommands'

export type { ChatMessage, ModelCapabilities, ModelEvent, ModelRequest, ModelTool, ModelToolCall } from '../../../contract/assistant'

export interface ModelPort {
  readonly id: string
  capabilities(): Promise<ModelCapabilities>
  stream(request: ModelRequest, signal: AbortSignal): AsyncIterable<ModelEvent>
}

// Where a provider's calls go, which decides what leaves the viewer's device.
export type Reach = 'device' | 'server' | 'cloud'

// A provider plus the model chosen for it; never the credential itself.
export interface Connection {
  provider: string
  providerLabel: string
  model: string
  reach: Reach
  // What leaves the device, in the viewer's words, shown before the first question.
  disclosure: string
}

export interface ProviderOption {
  id: string
  connection: Connection
  available: boolean
  reason?: string
  needsCredential?: boolean
}

export interface CredentialStore {
  get(provider: string): string | undefined
  // Kept in memory unless `remember` asks for the browser session too.
  set(provider: string, credential: string, remember: boolean): void
  clear(provider: string): void
}

export interface UndoRecord {
  callId: string
  label: string
  snapshot: ViewSnapshot
}

// A tool call whose arguments passed the contract and whose handles resolved; `name` gives the handle for an entity.
export interface ResolvedToolCall {
  callId: string
  spec: ToolSpec
  args: Record<string, unknown>
  ref?: EntityRef
  name(ref: EntityRef): string
}

export type ToolOutcome =
  | { ok: true, result: unknown, summary: string, undo?: UndoRecord, endsConversation?: boolean }
  | { ok: false, reason: string }

export interface ToolExecutor {
  run(call: ResolvedToolCall, signal: AbortSignal): Promise<ToolOutcome>
  undo(record: UndoRecord): void
}

export interface CatalogueKind {
  kind: string
  label: string
  plural: string
}

export interface CatalogueAction {
  id: string
  label: string
  effect: 'read' | 'write'
  target: 'node' | 'link' | 'scene'
  description?: string
  params?: ParamsSchema
}

export interface CatalogueSource {
  oracle: string
  context: string
  label: string
}

// What stays the same for as long as a context is open: it goes in the cached prefix of every request.
export interface ContextCatalogue {
  key: string
  title: string
  kinds: CatalogueKind[]
  relations: Array<{ kind: string, label: string }>
  events: Array<{ kind: string, label: string }>
  actions: CatalogueAction[]
  views: Array<{ id: string, label: string }>
  sources: CatalogueSource[]
}

// What changes from moment to moment: read for the brief that rides on each question.
export interface SceneFacts {
  view?: string
  kindsOff: string[]
  overview: Overview
  legend: LegendSection[]
  selected?: EntityDetails
  // The dominant kind's nodes, ranked by the field that sets size, else by recent activity.
  ranked?: { kind: string, by?: string, rows: SceneRow[] }
  // Every node of each other kind that has only a few.
  few?: Array<{ kind: string, rows: SceneRow[] }>
  rate: number
  errors60s: number
}

export interface ScenePort {
  catalogue(): ContextCatalogue
  facts(): SceneFacts
  exists(ref: EntityRef): boolean
  title(ref: EntityRef): string
  // The read actions an entity offers.
  // The reads and writes an entity offers.
  actionsOf(ref: EntityRef): string[]
}
