import { ActionTarget, ConfirmResult, DetailsDocument, Intent, Link, Node, ParamsSchema, RunIntentAnswer, RunIntentRequest, appliesTo, expandsSafely, templateVars } from '../../contract'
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
 *              resolved for it, and reads and writes with the parameters they take. `describe` is fetched when the
 *              inspector opens, so it is not listed. A write is offered whether or not the operator allows it; the
 *              server refuses one it does not.
 */

export const availableActions = (intents: ReadonlyArray<Intent> | undefined, ref: EntityRef, record: Readonly<Node> | Readonly<Link>): AvailableAction[] =>
  (intents || []).filter((intent) => intent.intent !== 'describe' && applies(intent, ref, record)).flatMap((intent): AvailableAction[] => {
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
  effect: 'read' | 'write'
  // An action whose one parameter is an enumeration is offered once per value.
  param?: { name: string, title: string, options: Array<string | number> }
  // Any other parameters are filled in on a form.
  params?: ParamsSchema
}

/**
 * sceneActions
 *
 * @description Every read and write a context declares on the whole scene, in declaration order: those with no
 *              parameters, those whose only parameter is an enumeration, and those whose parameters need a form.
 *              Nothing is read from an intent's id.
 */

export const sceneActions = (intents: ReadonlyArray<Intent> | undefined): SceneAction[] =>
  (intents || []).filter((intent) => intent.target === 'scene' && intent.effect !== 'navigate').map((intent): SceneAction => {
    const base = { id: intent.intent, label: intent.label, effect: intent.effect as 'read' | 'write', ...(intent.description ? { description: intent.description } : {}) }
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

// A write the server is waiting on: its text, as the server rendered it, until the person agrees or declines.
export interface Confirming {
  token: string
  text: string
  expiresAt: string
  label: string
  by: 'viewer' | 'assistant'
}

export interface ActionsState {
  described: Record<string, Described>
  running: Record<string, string>
  confirming?: Confirming
}

export interface ConfirmPort {
  confirm(token: string): Promise<RunIntentAnswer>
  cancel(token: string): void
}

export const DECLINED: string = 'you declined'

export type ActionOutcome = { ok: true, text?: string, details?: DetailsDocument } | { ok: false, reason: string }

const DESCRIBE_TTL_MS: number = 30000

const targetOf = (ref: EntityRef): ActionTarget => isNodeRef(ref) ? { node: ref.node } : { link: { ...ref.link } }

/**
 * ActionClient
 *
 * @description Runs the viewer's actions, which are declared intents, through the server and keeps what comes
 *              back: `describe` answers per entity, cached until the entity changes or 30 seconds pass, which actions
 *              are running, and the write waiting for the person to agree. A write's run resolves once they decide.
 */

export default class ActionClient {

  readonly store: Store<ActionsState> = createStore<ActionsState>({ described: {}, running: {} })

  private _send: (request: RunIntentRequest) => Promise<RunIntentAnswer>

  private _scheduler: Scheduler

  private _port: ConfirmPort

  private _decide: ((agreed: boolean) => void) | undefined

  constructor(send: (request: RunIntentRequest) => Promise<RunIntentAnswer>, port: ConfirmPort, scheduler: Scheduler = realScheduler) {
    this._send = send
    this._port = port
    this._scheduler = scheduler
  }

  /**
   * settle
   *
   * @description Shows a write's confirmation and waits for the person: agreeing sends its token back and answers
   *              with what the write answered; declining frees the token. A later confirmation replaces this one,
   *              as the server's does.
   */

  async settle(confirm: ConfirmResult, label: string, by: 'viewer' | 'assistant'): Promise<RunIntentAnswer> {
    this._decide?.(false)
    this.store.set({ ...this.store.get(), confirming: { token: confirm.token, text: confirm.text, expiresAt: confirm.expiresAt, label, by } })
    const agreed = await new Promise<boolean>((resolve) => { this._decide = resolve })
    if (this.store.get().confirming?.token === confirm.token) {
      this._decide = undefined
      const { described, running } = this.store.get()
      this.store.set({ described, running })
    }
    if (!agreed) { this._port.cancel(confirm.token); return { ok: false, reason: DECLINED } }
    return this._port.confirm(confirm.token)
  }

  agree(): void { this._decide?.(true) }

  decline(): void { this._decide?.(false) }

  private async _answer(request: RunIntentRequest, label: string): Promise<ActionOutcome> {
    const first = await this._send(request)
    const answer = first.ok && first.result.type === 'confirm' ? await this.settle(first.result, label, 'viewer') : first
    if (!answer.ok) { return answer }
    if (answer.result.type === 'details') { return { ok: true, details: answer.result.details } }
    if (answer.result.type === 'delta') { return { ok: true, text: answer.result.changed === 1 ? '1 change added to the scene' : `${answer.result.changed} changes added to the scene` } }
    if (answer.result.type === 'confirm') { return { ok: false, reason: 'the server asked for a second confirmation' } }
    return { ok: true, text: answer.result.text }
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

  async run(feed: string, action: string, ref: EntityRef, params: Record<string, unknown> = {}, label: string = action): Promise<ActionOutcome> {
    const key = refKey(ref)
    this.store.set({ ...this.store.get(), running: { ...this.store.get().running, [key]: action } })
    try {
      return await this._answer({ feed, intent: action, target: targetOf(ref), params }, label)
    } finally {
      const running = { ...this.store.get().running }
      delete running[key]
      this.store.set({ ...this.store.get(), running })
    }
  }

  async runScene(feed: string, intent: string, params: Record<string, unknown>, label: string = intent): Promise<ActionOutcome> {
    this.store.set({ ...this.store.get(), running: { ...this.store.get().running, scene: intent } })
    try {
      return await this._answer({ feed, intent, target: { scene: true }, params }, label)
    } finally {
      const running = { ...this.store.get().running }
      delete running.scene
      this.store.set({ ...this.store.get(), running })
    }
  }

  reset(): void {
    this.decline()
    this.store.set({ described: {}, running: {} })
  }
}
