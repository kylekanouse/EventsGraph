import { ConfirmResult, Manifest, OpenFeedAnswer, OpenFeedRequest, RunIntentAnswer, RunIntentRequest } from '../../contract'
import type ProviderDirectory from '../assistant/directory'
import { OPENROUTER, listOpenRouterModels, openRouterConnection, openRouterProvider } from '../assistant/openrouter'
import { finishSignIn, signInUrl } from '../assistant/oauth'
import type { Fetch } from '../../models/stream'
import type { EntityDetails, Overview } from '../viewmodel/EntityDetails'
import type { LegendSection } from '../viewmodel/legend'
import type Semantics from '../viewmodel/Semantics'
import type { ViewsState } from '../viewmodel/views'
import { EntityRef } from '../viewmodel/refs'
import { SceneCommands, clean } from '../viewmodel/sceneCommands'
import { createStore } from '../viewmodel/store'
import Conversation, { Describe } from '../viewmodel/assistant/Conversation'
import type { AssistantControls, ProvidersState } from '../viewmodel/assistant/controls'
import type { ContextCatalogue, SceneFacts, ScenePort } from '../viewmodel/assistant/ports'
import { assistantTools } from './assistantTools'

export interface AssistantDeps {
  commands: SceneCommands
  directory: ProviderDirectory
  open(request: OpenFeedRequest): Promise<OpenFeedAnswer>
  runIntent(request: RunIntentRequest): Promise<RunIntentAnswer>
  // Shows a write the assistant proposed and answers once the viewer decides.
  settle(confirm: ConfirmResult, label: string): Promise<RunIntentAnswer>
  cancel(token: string): void
  feed(): string | undefined
  manifests(): Manifest[]
  contextKey(): string | undefined
  title(): string
  semantics(): Semantics
  views(): ViewsState
  overview(): Overview
  legend(): LegendSection[]
  selected(): EntityRef | undefined
  details(ref: EntityRef): EntityDetails
  entityTitle(ref: EntityRef): string
  kindsOff(): string[]
  // Activities on an entity in the last 60 seconds.
  activity(ref: EntityRef): number
  rate(): { rate: number, errors60s: number }
  onContext(listener: () => void): () => void
  storage?: () => Storage | undefined
  page?: PagePort
  fetch?: Fetch
}

// The page's address, for a sign-in that leaves it and comes back.
export interface PagePort {
  search(): string
  origin(): string
  // Where a sign-in comes back to: this page, without its sign-in parameters.
  callback(): string
  go(url: string): void
  forget(params: string[]): void
  session(): Storage | undefined
}

export const browserPage: PagePort = {
  search: () => window.location.search,
  origin: () => window.location.origin,
  callback: () => {
    const url = new URL(window.location.href)
    ;['code', 'state'].forEach((name) => url.searchParams.delete(name))
    return url.toString()
  },
  go: (url) => { window.location.assign(url) },
  forget: (params) => {
    const url = new URL(window.location.href)
    params.forEach((name) => url.searchParams.delete(name))
    window.history.replaceState(window.history.state, '', url.toString())
  },
  session: () => { try { return window.sessionStorage } catch { return undefined } },
}

const CONNECTION_KEY: string = 'eventsgraph:assistant:connection'

const local = (): Storage | undefined => {
  try { return window.localStorage } catch { return undefined }
}

const RANKED: number = 20

// Kinds with at most this many nodes are listed whole.
const FEW: number = 12

const catalogueOf = (deps: AssistantDeps): ContextCatalogue => {
  const meaning = deps.semantics()
  const context = meaning.context
  return {
    key: deps.contextKey() ?? '',
    title: deps.title(),
    kinds: (context?.kinds?.node ?? []).map((k) => ({ kind: k.kind, label: meaning.kindLabel(k.kind), plural: meaning.kindLabel(k.kind, true) })),
    relations: (context?.kinds?.link ?? []).map((k) => ({ kind: k.kind, label: k.label ?? k.kind })),
    events: (context?.kinds?.activity ?? []).map((k) => ({ kind: k.kind, label: k.label ?? k.kind })),
    actions: (context?.intents ?? []).filter((intent) => intent.effect !== 'navigate' && intent.intent !== 'describe').map((intent) => ({ id: intent.intent, label: intent.label, effect: intent.effect as 'read' | 'write', target: intent.target ?? 'node', ...(intent.description ? { description: intent.description } : {}), ...(intent.params ? { params: intent.params } : {}) })),
    views: deps.views().options.map(({ id, label }) => ({ id, label })),
    sources: deps.manifests().flatMap((manifest) => manifest.contexts.map((c) => ({ oracle: manifest.oracle.id, context: c.id, label: `${manifest.oracle.label}: ${c.label}` }))),
  }
}

// The dominant kind's leading nodes: by its declared measure when it has one, else by activity in the last minute.
const rankedOf = (deps: AssistantDeps, overview: Overview): SceneFacts['ranked'] => {
  const kind = overview.kinds.find((k) => k.kind)?.kind
  if (!kind) { return undefined }
  const meaning = deps.semantics()
  const sample = deps.commands.queryScene({ kind, limit: 1 }).rows[0]
  const measure = meaning.magnitudeFieldOf(kind)?.key
  const by = sample?.values.find((value) => value.key === measure)?.key
  if (by) { return { kind, by, rows: deps.commands.queryScene({ kind, sort: by, limit: RANKED }).rows } }
  const rows = deps.commands.queryScene({ kind, limit: 50 }).rows
    .map((row) => ({ row, activity: deps.activity(row.ref) }))
    .sort((a, b) => b.activity - a.activity)
    .slice(0, RANKED)
    .map(({ row }) => row)
  return { kind, rows }
}

const describeCall = (deps: AssistantDeps): Describe => (spec, args, ref) => {
  const details: Array<{ label: string, value: string }> = []
  if (spec.id === 'run_read') {
    const action = deps.semantics().context?.intents?.find((candidate) => candidate.intent === args.action)
    const target = ref ? deps.entityTitle(ref) : 'the whole scene'
    details.push({ label: 'Read', value: action?.label ?? String(args.action) }, { label: 'On', value: clean(target, 200) }, { label: 'Source', value: deps.title() })
    Object.entries((args.params as Record<string, unknown>) ?? {}).forEach(([key, value]) => details.push({ label: key, value: clean(typeof value === 'string' ? value : JSON.stringify(value), 300) }))
    return { summary: `Run ${action?.label ?? String(args.action)} on ${clean(target, 200)}. The source is asked, and what it finds joins your view; only you see it.`, details }
  }
  if (spec.id === 'open_context') {
    const listed = catalogueOf(deps).sources.find((source) => source.oracle === args.oracle && source.context === args.context)
    Object.entries((args.params as Record<string, unknown>) ?? {}).forEach(([key, value]) => details.push({ label: key, value: clean(typeof value === 'string' ? value : JSON.stringify(value), 300) }))
    return { summary: `Open ${listed?.label ?? `${String(args.oracle)}/${String(args.context)}`}. It replaces what the scene shows, and the conversation starts again.`, details }
  }
  return { summary: spec.title, details }
}

/**
 * createAssistant
 *
 * @description Wires the assistant: the conversation over this viewer's scene, the tool executor, the providers the
 *              viewer can choose from, and the facade renderers use. The last provider used is remembered by id,
 *              never with a credential, and a local one is connected again without asking.
 */

export const createAssistant = (deps: AssistantDeps): AssistantControls & { dispose(): void } => {

  const storage = deps.storage ?? local
  const scene: ScenePort = {
    catalogue: () => catalogueOf(deps),
    facts: () => {
      const overview = deps.overview()
      const selected = deps.selected()
      return {
        view: deps.views().current,
        kindsOff: deps.kindsOff(),
        overview,
        legend: deps.legend(),
        ...(selected ? { selected: deps.details(selected) } : {}),
        ranked: rankedOf(deps, overview),
        few: overview.kinds.slice(1).filter((k) => k.kind && k.count <= FEW).map((k) => ({ kind: k.kind, rows: deps.commands.queryScene({ kind: k.kind, limit: FEW }).rows })),
        ...deps.rate(),
      }
    },
    exists: (ref) => deps.commands.exists(ref),
    title: (ref) => deps.entityTitle(ref),
    actionsOf: (ref) => deps.commands.exists(ref) ? deps.details(ref).actions.filter((action) => action.effect !== 'navigate').map((action) => action.id) : [],
  }

  const conversation = new Conversation({
    scene,
    tools: assistantTools({ commands: deps.commands, open: deps.open, runIntent: deps.runIntent, settle: deps.settle, cancel: deps.cancel, feed: deps.feed, manifests: deps.manifests, contextKey: deps.contextKey }),
  })
  conversation.describe = describeCall(deps)

  const remembered = (): string | undefined => { try { return storage()?.getItem(CONNECTION_KEY) ?? undefined } catch { return undefined } }
  const remember = (id: string | undefined): void => {
    try { if (id) { storage()?.setItem(CONNECTION_KEY, id) } else { storage()?.removeItem(CONNECTION_KEY) } } catch { /* storage unavailable */ }
  }

  const providers = createStore<ProvidersState>({ loading: false, options: [], preferred: remembered() })
  const fetcher: Fetch = deps.fetch ?? ((...args) => fetch(...args))
  const page = deps.page ?? browserPage
  const credentials = deps.directory.credentials
  deps.directory.add(openRouterProvider(credentials, () => providers.get().preferred, () => page.origin(), fetcher))

  const connect = (optionId: string, credential?: { value: string, remember: boolean }): boolean => {
    const option = providers.get().options.find((candidate) => candidate.id === optionId)
    if (!option) { return false }
    if (credential) { deps.directory.credentials.set(option.connection.provider, credential.value, credential.remember) }
    const port = deps.directory.port(option)
    if (!port) { return false }
    conversation.connect(port, option.connection)
    remember(option.id)
    providers.set({ ...providers.get(), preferred: option.id })
    return true
  }

  const refreshProviders = async (): Promise<void> => {
    providers.set({ ...providers.get(), loading: true })
    const options = await deps.directory.list()
    providers.set({ ...providers.get(), loading: false, options })
    const preferred = providers.get().preferred
    const again = options.find((option) => option.id === preferred && option.available && option.connection.reach === 'device')
    if (!conversation.state.connection && again) { connect(again.id) }
  }

  const offContext = deps.onContext(() => conversation.contextChanged(deps.contextKey()))
  conversation.contextChanged(deps.contextKey())

  const session = page.session()
  if (session) {
    void finishSignIn(page.search(), session, fetcher).then((signedIn) => {
      if (!signedIn) { return }
      page.forget(['code', 'state'])
      credentials.set(OPENROUTER, signedIn.key, signedIn.remember)
      conversation.note('Signed in to OpenRouter. Choose a model to use.')
      conversation.requestOpen()
    }).catch((err: Error) => {
      page.forget(['code', 'state'])
      conversation.note(`OpenRouter sign-in failed: ${err.message}`)
      conversation.requestOpen()
    })
  }

  const openRouter: AssistantControls['openRouter'] = {
    hasKey: () => !!credentials.get(OPENROUTER),
    setKey: (key, keep) => { if (key.trim()) { credentials.set(OPENROUTER, key.trim(), keep) } },
    forget: () => {
      credentials.clear(OPENROUTER)
      if (conversation.state.connection?.provider === OPENROUTER) { conversation.disconnect() }
    },
    signIn: async ({ limit, remember: keep }) => {
      const storage = page.session()
      if (!storage) { conversation.note('Signing in needs this browser\'s session storage, which is not available; paste a key instead.'); return }
      page.go(await signInUrl({ callback: page.callback(), limit, remember: keep, storage }))
    },
    models: () => listOpenRouterModels(fetcher),
    connect: (model) => {
      if (!credentials.get(OPENROUTER)) { return false }
      const option = { id: `${OPENROUTER}:${model}`, available: true, connection: openRouterConnection(model) }
      const port = deps.directory.port(option)
      if (!port) { return false }
      conversation.connect(port, option.connection)
      remember(option.id)
      providers.set({ ...providers.get(), preferred: option.id })
      return true
    },
  }

  return {
    store: conversation.store,
    providers,
    refreshProviders,
    connect,
    disconnect: () => { conversation.disconnect(); remember(undefined) },
    ask: (question, options) => { void conversation.ask(question, options) },
    approve: (callId, always) => conversation.approve(callId, always),
    decline: (callId) => conversation.decline(callId),
    undo: (callId) => conversation.undo(callId),
    cancel: () => conversation.cancel(),
    reset: () => conversation.reset(),
    setThinking: (thinking) => conversation.setThinking(thinking),
    presets: () => conversation.presets(),
    open: (preset) => {
      conversation.requestOpen()
      if (preset && conversation.state.connection) { void conversation.ask(preset.question) }
    },
    show: (ref) => { deps.commands.focus(ref) },
    openRouter,
    dispose: () => {
      offContext()
      conversation.cancel()
    },
  }
}
