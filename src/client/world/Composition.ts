import { CONTRACT_VERSION, FeedEnded, Manifest, Message, OpenFeedAnswer, OpenFeedRequest, Translation, TranslationSchema } from '../../contract'
import HeldGraph from '../../compose/heldGraph'
import { AddFile, AddUrl, ComposedSource, CompositionControls, CompositionState, OfferedContext } from '../viewmodel/composition'
import { Store, createStore } from '../viewmodel/store'
import { ComposerPort } from './composerPort'
import { createComposerWorker } from './createComposerWorker'
import { LocalTransport, Stop, startLocal } from './localSources'

export interface ExtraFeeds {
  openExtra(request: OpenFeedRequest, handlers: { message(message: Message): void, ended(ended: FeedEnded): void }): Promise<OpenFeedAnswer>
  closeExtra(feed: string): void
  fetchManifests(): Promise<Manifest[]>
}

const parseTranslation = (text: string | undefined): Translation => {
  let json: unknown
  try { json = JSON.parse(text ?? '') } catch { throw new Error('the bindings are not JSON') }
  const checked = TranslationSchema.safeParse(json)
  if (!checked.success) { throw new Error(`the bindings are not a translation: ${checked.error.issues.slice(0, 2).map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`) }
  return checked.data
}

/**
 * Composition
 *
 * @description What this browser adds to the scene: sources it fetches or reads from a file, and extra server
 *              contexts, composed with the current server feed by the shared World in a worker. Until the first
 *              addition the server's messages go straight to the scene; from then on the worker's stream does,
 *              started from what the scene already holds.
 */

export default class Composition implements CompositionControls {

  readonly store: Store<CompositionState> = createStore<CompositionState>({ sources: [] })

  private _emit: (message: Message) => void

  private _feeds: ExtraFeeds

  private _createPort: () => ComposerPort

  private _port: ComposerPort | undefined

  private _held: HeldGraph = new HeldGraph()

  private _feed: string | undefined

  private _seq: number = 0

  private _stops: Map<string, Stop> = new Map()

  private _count: number = 0

  constructor(emit: (message: Message) => void, feeds: ExtraFeeds, createPort: () => ComposerPort = createComposerWorker) {
    this._emit = emit
    this._feeds = feeds
    this._createPort = createPort
  }

  server(message: Message): void {
    if (message.feed !== this._feed) { this._held = new HeldGraph(); this._feed = message.feed }
    this._seq = message.seq
    if (message.type === 'snapshot') { this._held.snapshot(message.graph) }
    if (message.type === 'delta') { this._held.delta(message.delta) }
    if (this._port) { this._port.postMessage({ op: 'server', message }) } else { this._emit(message) }
  }

  private _patch(id: string, patch: Partial<ComposedSource>): void {
    this.store.update((state) => ({ sources: state.sources.map((source) => source.id === id ? { ...source, ...patch } : source) }))
  }

  private _activate(): ComposerPort {
    if (this._port) { return this._port }
    if (!this._feed) { throw new Error('open a context first; what you add is composed with it') }
    const port = this._createPort()
    port.onmessage = ({ data }) => {
      if (data.op === 'emit') { this._emit(data.message); return }
      const { id, entities, error } = data.status
      this._patch(id, { entities, status: error ? 'failed' : 'live', ...(error ? { error } : { error: undefined }) })
    }
    port.postMessage({ op: 'seed', message: { contractVersion: CONTRACT_VERSION, feed: this._feed, seq: this._seq, type: 'snapshot', graph: { nodes: this._held.nodes(), links: this._held.links() } } })
    this._port = port
    return port
  }

  private _local(label: string, kind: 'url' | 'file', detail: string, format: 'graph' | 'translation', translationText: string | undefined, transport: LocalTransport): void {
    const translation = format === 'translation' ? parseTranslation(translationText) : undefined
    const port = this._activate()
    const id = `local-${++this._count}`
    this.store.update((state) => ({ sources: [...state.sources, { id, label, kind, detail, status: 'loading' }] }))
    port.postMessage({ op: 'addLocal', spec: { id, label, format, ...(translation ? { translation } : {}) } })
    this._stops.set(id, startLocal(transport, (json) => port.postMessage({ op: 'local', id, json }), (error) => this._patch(id, { status: 'failed', error })))
  }

  addUrl(input: AddUrl): void {
    const transport: LocalTransport = input.transport === 'fetch' ? { kind: 'fetch', url: input.url, intervalSec: input.intervalSec ?? 60 } : { kind: input.transport === 'events' ? 'events' : 'socket', url: input.url }
    this._local(input.label || new URL(input.url).host, 'url', input.url, input.format, input.translation, transport)
  }

  addFile(input: AddFile): void {
    this._local(input.name, 'file', `${input.name}, read once`, input.format, input.translation, { kind: 'file', name: input.name, text: input.text })
  }

  async offered(): Promise<OfferedContext[]> {
    const manifests = await this._feeds.fetchManifests()
    return manifests.flatMap((manifest) => manifest.contexts.filter((c) => c.streamable !== false)
      .map((c) => ({ request: { oracle: manifest.oracle.id, context: c.id, params: {} }, label: `${manifest.oracle.label}: ${c.label}` })))
  }

  async addContext(request: OpenFeedRequest, label: string): Promise<void> {
    const port = this._activate()
    const answer = await this._feeds.openExtra(request, {
      message: (message) => port.postMessage({ op: 'extra', id: message.feed, label, message }),
      ended: (ended) => this._patch(ended.feed, { status: ended.status === 'failed' ? 'failed' : 'live', ...(ended.reason ? { error: ended.reason } : {}) }),
    })
    if (!answer.ok) { throw new Error(answer.reason) }
    this.store.update((state) => ({ sources: [...state.sources, { id: answer.feed, label, kind: 'context', detail: `${request.oracle} › ${request.context}, from the server`, status: 'live' }] }))
  }

  remove(id: string): void {
    const source = this.store.get().sources.find((s) => s.id === id)
    if (!source) { return }
    this._stops.get(id)?.()
    this._stops.delete(id)
    if (source.kind === 'context') { this._feeds.closeExtra(id) }
    this._port?.postMessage({ op: 'remove', id })
    this.store.update((state) => ({ sources: state.sources.filter((s) => s.id !== id) }))
  }

  dispose(): void {
    [...this.store.get().sources].forEach((source) => this.remove(source.id))
    this._port?.terminate?.()
  }
}
