import { ActionTarget, DetailsDocument, Intent, Link, Node, ParamsSchema, RunIntentAnswer, RunIntentRequest, appliesTo, expandsSafely, templateVars } from '../../contract'
import type { AvailableAction } from './EntityDetails'
import { EntityRef, isNodeRef, refKey } from './refs'
import { Scheduler, Store, createStore, realScheduler } from './store'

const applies = (intent: Intent, ref: EntityRef, record: Readonly<Node> | Readonly<Link>): boolean =>
  appliesTo(intent, isNodeRef(ref) ? 'node' : 'link', record as Record<string, unknown>)

// A navigate intent's link for this entity, or undefined when the expansion would leave the template's origin.
export const resolveNavigate = (intent: Intent, record: Readonly<Node> | Readonly<Link>): string | undefined =>
  intent.effect === 'navigate' && intent.url ? expandsSafely(intent.url, templateVars(record as never)) : undefined

/**
 * availableActions
 *
 * @description The declared intents that apply to an entity, as the actions this viewer offers: navigate links
 *              resolved for it, and reads with the parameters they take. `describe` is fetched when the inspector
 *              opens, so it is not listed; writes are not offered.
 */

export const availableActions = (intents: ReadonlyArray<Intent> | undefined, ref: EntityRef, record: Readonly<Node> | Readonly<Link>): AvailableAction[] =>
  (intents || []).filter((intent) => intent.intent !== 'describe' && intent.effect !== 'write' && applies(intent, ref, record)).flatMap((intent): AvailableAction[] => {
    const base = { id: intent.intent, label: intent.label, effect: intent.effect, ...(intent.description ? { description: intent.description } : {}) }
    if (intent.effect !== 'navigate') { return [{ ...base, ...(hasParams(intent.params) ? { params: intent.params } : {}) }] }
    const url = resolveNavigate(intent, record)
    return url ? [{ ...base, url }] : []
  })

const hasParams = (params: ParamsSchema | undefined): params is ParamsSchema => Object.keys(params?.properties ?? {}).length > 0

export interface SceneAction {
  id: string
  label: string
  description?: string
  // An action whose one parameter is an enumeration is offered once per value.
  param?: { name: string, title: string, options: Array<string | number> }
  // Any other parameters are filled in on a form.
  params?: ParamsSchema
}

/**
 * sceneActions
 *
 * @description Every read a context declares on the whole scene, in declaration order: those with no parameters,
 *              those whose only parameter is an enumeration, and those whose parameters need a form. Nothing is read
 *              from an intent's id.
 */

export const sceneActions = (intents: ReadonlyArray<Intent> | undefined): SceneAction[] =>
  (intents || []).filter((intent) => intent.target === 'scene' && intent.effect === 'read').map((intent): SceneAction => {
    const base = { id: intent.intent, label: intent.label, ...(intent.description ? { description: intent.description } : {}) }
    if (!hasParams(intent.params)) { return base }
    const properties = Object.entries(intent.params.properties)
    const [name, property] = properties[0]
    return properties.length === 1 && property.enum?.length ? { ...base, param: { name, title: property.title ?? name, options: [...property.enum] } } : { ...base, params: intent.params }
  })

export const canDescribe = (intents: ReadonlyArray<Intent> | undefined, ref: EntityRef, record: Readonly<Node> | Readonly<Link>): boolean =>
  (intents || []).some((intent) => intent.intent === 'describe' && applies(intent, ref, record))

export interface Described {
  status: 'loading' | 'done' | 'failed'
  details?: DetailsDocument
  reason?: string
  at: number
  // The record the answer describes; a different record means the entity changed.
  signature: string
}

export interface ActionsState {
  described: Record<string, Described>
  running: Record<string, string>
}

export type ActionOutcome = { ok: true, text?: string, details?: DetailsDocument } | { ok: false, reason: string }

const DESCRIBE_TTL_MS: number = 30000

const targetOf = (ref: EntityRef): ActionTarget => isNodeRef(ref) ? { node: ref.node } : { link: { ...ref.link } }

/**
 * ActionClient
 *
 * @description Runs the viewer's actions, which are declared intents, through the server and keeps what comes back: `describe` answers per entity, cached
 *              until the entity changes or 30 seconds pass, and which actions are running.
 */

export default class ActionClient {

  readonly store: Store<ActionsState> = createStore<ActionsState>({ described: {}, running: {} })

  private _send: (request: RunIntentRequest) => Promise<RunIntentAnswer>

  private _scheduler: Scheduler

  constructor(send: (request: RunIntentRequest) => Promise<RunIntentAnswer>, scheduler: Scheduler = realScheduler) {
    this._send = send
    this._scheduler = scheduler
  }

  private _set(key: string, entry: Described): void {
    this.store.set({ ...this.store.get(), described: { ...this.store.get().described, [key]: entry } })
  }

  describe(feed: string, ref: EntityRef, record: Readonly<Node> | Readonly<Link>): void {
    const key = refKey(ref), signature = JSON.stringify(record), now = this._scheduler.now()
    const cached = this.store.get().described[key]
    if (cached && cached.signature === signature && (cached.status === 'loading' || now - cached.at < DESCRIBE_TTL_MS)) { return }
    this._set(key, { status: 'loading', at: now, signature, ...(cached?.details ? { details: cached.details } : {}) })
    void this._send({ feed, intent: 'describe', target: targetOf(ref), params: {} }).then((answer) => {
      if (this.store.get().described[key]?.signature !== signature) { return }
      this._set(key, answer.ok && answer.result.type === 'details'
        ? { status: 'done', details: answer.result.details, at: this._scheduler.now(), signature }
        : { status: 'failed', reason: answer.ok ? 'describe did not answer with details' : answer.reason, at: this._scheduler.now(), signature })
    })
  }

  async run(feed: string, action: string, ref: EntityRef, params: Record<string, unknown> = {}): Promise<ActionOutcome> {
    const key = refKey(ref)
    this.store.set({ ...this.store.get(), running: { ...this.store.get().running, [key]: action } })
    try {
      const answer = await this._send({ feed, intent: action, target: targetOf(ref), params })
      if (!answer.ok) { return answer }
      if (answer.result.type === 'details') { return { ok: true, details: answer.result.details } }
      if (answer.result.type === 'delta') { return { ok: true, text: answer.result.changed === 1 ? '1 change added to the scene' : `${answer.result.changed} changes added to the scene` } }
      return { ok: true, text: answer.result.text }
    } finally {
      const running = { ...this.store.get().running }
      delete running[key]
      this.store.set({ ...this.store.get(), running })
    }
  }

  async runScene(feed: string, intent: string, params: Record<string, unknown>): Promise<ActionOutcome> {
    this.store.set({ ...this.store.get(), running: { ...this.store.get().running, scene: intent } })
    try {
      const answer = await this._send({ feed, intent, target: { scene: true }, params })
      if (!answer.ok) { return answer }
      if (answer.result.type === 'details') { return { ok: true, details: answer.result.details } }
      if (answer.result.type === 'delta') { return { ok: true, text: answer.result.changed === 1 ? '1 change added to the scene' : `${answer.result.changed} changes added to the scene` } }
      return { ok: true, text: answer.result.text }
    } finally {
      const running = { ...this.store.get().running }
      delete running.scene
      this.store.set({ ...this.store.get(), running })
    }
  }

  reset(): void { this.store.set({ described: {}, running: {} }) }
}
