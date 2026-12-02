import { Ontology, OpenFeedRequest } from '../../contract'
import { EntityRef, isNodeRef } from './refs'
import { Store } from './store'

export interface ComposedSource {
  id: string
  label: string
  kind: 'url' | 'file' | 'context'
  detail: string
  status: 'loading' | 'live' | 'failed'
  entities?: number
  error?: string
}

export interface CompositionState {
  sources: ComposedSource[]
  // Types the viewer's own sources propose: which of their fields carry which meaning. For this viewer only.
  proposals?: Ontology[]
}

export interface AddUrl {
  url: string
  label?: string
  transport: 'fetch' | 'events' | 'socket'
  intervalSec?: number
  format: 'graph' | 'translation'
  translation?: string
}

export interface AddFile {
  name: string
  text: string
  format: 'graph' | 'translation'
  translation?: string
}

// What renderers may ask of browser composition. The adds throw, saying why, when a request cannot be read.
export interface OfferedContext {
  request: OpenFeedRequest
  label: string
}

export interface CompositionControls {
  store: Store<CompositionState>
  offered(): Promise<OfferedContext[]>
  addUrl(input: AddUrl): void
  addFile(input: AddFile): void
  addContext(request: OpenFeedRequest, label: string): Promise<void>
  remove(id: string): void
}

export const BROWSER_NODE_PREFIX: string = 'browser:'

// The server knows only its own entities, so only they can be asked of it; links out still work for the rest.
export const askable = (ref: EntityRef): boolean => isNodeRef(ref)
  ? !ref.node.startsWith(BROWSER_NODE_PREFIX)
  : !ref.link.source.startsWith(BROWSER_NODE_PREFIX) && !ref.link.target.startsWith(BROWSER_NODE_PREFIX)
