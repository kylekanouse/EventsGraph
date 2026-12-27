import { RiskLevel, ToolSpec, toolSchema, toolsFor } from '../../../contract/tools'
import { EntityRef } from '../refs'
import { Store, createStore } from '../store'
import Budget, { BudgetLimits } from './budget'
import { buildBrief, estimateTokens } from './brief'
import { AnswerPart, parseAnswer } from './citations'
import HandleTable from './handles'
import ViewHistory from './history'
import Policy, { Approval } from './policy'
import type { ChatMessage, Connection, ModelEvent, ModelPort, ModelTool, ModelToolCall, ScenePort, ToolExecutor, ToolOutcome } from './ports'
import { Preset, presetsFor } from './presets'
import { SHORT_ANSWER, systemPrompt } from './prompt'
import { checkToolCall, proposalOf } from './validate'

export type TurnStatus = 'thinking' | 'awaiting approval' | 'running tool' | 'answered' | 'failed' | 'cancelled'

export type DomainEvent =
  | 'TurnStarted' | 'ModelCallStarted' | 'ModelCallFinished' | 'ToolCallProposed' | 'ToolCallApproved' | 'ToolCallDeclined'
  | 'ToolCallExecuted' | 'ToolCallRefused' | 'ViewChangeUndone' | 'TurnAnswered' | 'TurnFailed' | 'TurnCancelled' | 'ConversationReset'

export interface TraceEntry {
  at: number
  event: DomainEvent
  detail?: Record<string, unknown>
}

export interface ToolCallView {
  callId: string
  tool: string
  title: string
  risk: RiskLevel
  args: Record<string, unknown>
  status: 'refused' | 'awaiting approval' | 'declined' | 'running' | 'done' | 'failed' | 'not run'
  outcome?: string
  ms?: number
}

export interface ModelCallView {
  model: string
  ms: number
  inputTokens?: number
  outputTokens?: number
  cachedTokens?: number
}

export interface Turn {
  id: number
  question: string
  status: TurnStatus
  // The answer as it streams in; parts once it is complete.
  text: string
  parts: AnswerPart[]
  toolCalls: ToolCallView[]
  modelCalls: ModelCallView[]
  trace: TraceEntry[]
  thinking: boolean
  briefTokens: number
  reason?: string
  startedAt: number
  endedAt?: number
}

export interface ApprovalRequest {
  turn: number
  callId: string
  tool: string
  title: string
  // What the call would do, in the viewer's words.
  summary: string
  details: Array<{ label: string, value: string }>
}

export interface AssistantState {
  connection?: Connection
  turns: Turn[]
  busy: boolean
  approval?: ApprovalRequest
  undoable: Array<{ callId: string, label: string }>
  // Thinking for the next question only.
  thinking: boolean
  usage: { inputTokens: number, outputTokens: number }
  notice?: string
  // Rises when something asks for the assistant to be shown.
  openRequests: number
}

export interface ConversationDeps {
  scene: ScenePort
  tools: ToolExecutor
  budget?: BudgetLimits
  now?: () => number
  // Estimated tokens of conversation history kept; the oldest questions go first.
  historyTokens?: number
}

export interface AskOptions {
  thinking?: boolean
  // Ask for a short plain answer, as the headset does.
  short?: boolean
}

// Shown for an approval: what the call would do, so the viewer can judge it.
export type Describe = (spec: ToolSpec, args: Record<string, unknown>, ref: EntityRef | undefined) => { summary: string, details: Array<{ label: string, value: string }> }

const RESULT_CHARS: number = 8000

const HISTORY_TOKENS: number = 12000

class Cancelled extends Error {}

const DECLINED: string = 'The viewer declined. Do not ask again for the same thing in this answer.'

// Sent as a user message, but part of the question before it.
const CORRECTION: string = 'That was only text, so nothing ran. Call the tool itself.'

const REFUSAL_CHARS: number = 200

// Keys sorted at every level, so the same call is recognised whatever order the model wrote its arguments in.
const stableJson = (value: unknown): string => JSON.stringify(value ?? {}, (_, v: unknown) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) : v)

const EMPTY: AssistantState = { turns: [], busy: false, undoable: [], thinking: false, usage: { inputTokens: 0, outputTokens: 0 }, openRequests: 0 }

const resultText = (outcome: ToolOutcome): string => {
  const text = JSON.stringify(outcome.ok ? { ok: true, result: outcome.result } : outcome)
  return text.length > RESULT_CHARS ? text.slice(0, RESULT_CHARS) + '…(cut)' : text
}

const defaultDescribe: Describe = (spec, args) => ({
  summary: spec.title,
  details: Object.entries(args).map(([label, value]) => ({ label, value: typeof value === 'string' ? value : JSON.stringify(value) })),
})

/**
 * Conversation
 *
 * @description The Assistance aggregate: one viewer's exchange with one model about their scene. One turn runs at a
 *              time. Every tool call is checked against the contract and the current scene before it runs;
 *              consequential calls wait for the viewer's approval; view changes record how to undo them first.
 *              Budgets end a turn with a reason, and a cancelled turn never interrupts a tool that already started.
 */

export default class Conversation {

  readonly store: Store<AssistantState> = createStore<AssistantState>(EMPTY)

  private _scene      : ScenePort

  private _tools      : ToolExecutor

  private _specs      : Array<ToolSpec & Required<Pick<ToolSpec, 'assistant'>>>

  private _modelTools : ModelTool[]

  private _budget     : Budget

  private _policy     : Policy          = new Policy()

  private _handles    : HandleTable     = new HandleTable()

  private _history    : ViewHistory     = new ViewHistory()

  private _messages   : ChatMessage[]   = []

  private _port       : ModelPort | undefined

  private _abort      : AbortController | undefined

  private _approve    : ((approval: Approval | 'cancel') => void) | undefined

  private _contextKey : string | undefined

  private _resetAfterTurn : boolean     = false

  // The assistant's own open_context is running, so the context change it causes ends the turn instead of cancelling it.
  private _opening    : boolean         = false

  private _generation : number          = 0

  private _turnIds    : number          = 0

  private _now        : () => number

  private _historyTokens : number

  describe: Describe = defaultDescribe

  constructor(deps: ConversationDeps) {
    this._scene = deps.scene
    this._tools = deps.tools
    this._budget = new Budget(deps.budget)
    this._now = deps.now ?? Date.now
    this._historyTokens = deps.historyTokens ?? HISTORY_TOKENS
    this._specs = toolsFor('assistant')
    this._modelTools = this._specs.map((spec) => ({ name: spec.assistant.name, description: spec.assistant.description, parameters: toolSchema(spec.assistant.input) }))
  }

  get state(): AssistantState { return this.store.get() }

  get handles(): HandleTable { return this._handles }

  private _patch(patch: Partial<AssistantState>): void { this.store.set({ ...this.state, ...patch }) }

  private _patchTurn(id: number, change: (turn: Turn) => Partial<Turn>): void {
    this._patch({ turns: this.state.turns.map((turn) => turn.id === id ? { ...turn, ...change(turn) } : turn) })
  }

  private _trace(id: number, event: DomainEvent, detail?: Record<string, unknown>): void {
    this._patchTurn(id, (turn) => ({ trace: [...turn.trace, { at: this._now(), event, ...(detail ? { detail } : {}) }] }))
  }

  private _patchCall(id: number, callId: string, patch: Partial<ToolCallView>): void {
    this._patchTurn(id, (turn) => ({ toolCalls: turn.toolCalls.map((call) => call.callId === callId ? { ...call, ...patch } : call) }))
  }

  connect(port: ModelPort, connection: Connection): void {
    this._port = port
    this._patch({ connection, notice: undefined })
  }

  disconnect(): void {
    this.cancel()
    this._port = undefined
    this._patch({ connection: undefined })
  }

  setThinking(thinking: boolean): void { this._patch({ thinking }) }

  note(notice: string): void { this._patch({ notice }) }

  requestOpen(): void { this._patch({ openRequests: this.state.openRequests + 1 }) }

  presets(): Preset[] {
    const facts = this._scene.facts()
    return presetsFor(facts.selected, facts.overview.nodes > 0)
  }

  // Handles, kinds and actions belong to a context, so a new context starts the conversation again.
  contextChanged(key: string | undefined): void {
    if (key === this._contextKey) { return }
    const first = this._contextKey === undefined && !this.state.turns.length
    this._contextKey = key
    if (first) { return }
    if (this.state.busy && this._opening) { this._resetAfterTurn = true; return }
    this.reset('The open context changed, so the conversation started again.')
  }

  reset(notice?: string): void {
    this.cancel()
    this._generation++
    this._messages = []
    this._handles = new HandleTable()
    this._history.clear()
    this._policy.reset()
    this._budget.reset()
    this._resetAfterTurn = false
    this.store.set({ ...EMPTY, connection: this.state.connection, openRequests: this.state.openRequests, notice })
  }

  cancel(): void {
    this._abort?.abort()
    this._approve?.('cancel')
  }

  approve(callId: string, always: boolean = false): void {
    if (this.state.approval?.callId === callId) { this._approve?.(always ? 'always' : 'once') }
  }

  decline(callId: string): void {
    if (this.state.approval?.callId === callId) { this._approve?.('skip') }
  }

  undo(callId: string): void {
    const record = this._history.take(callId)
    if (!record) { return }
    this._tools.undo(record)
    this._patch({ undoable: this._history.list().map(({ callId: id, label }) => ({ callId: id, label })) })
    const turn = this.state.turns.find((candidate) => candidate.toolCalls.some((call) => call.callId === callId))
    if (turn) { this._trace(turn.id, 'ViewChangeUndone', { callId }) }
  }

  // The oldest questions are dropped, whole, once the history is over its budget; the latest always stays.
  private _window(): ChatMessage[] {
    const starts = this._messages.flatMap((message, at) => message.role === 'user' && message.content !== CORRECTION ? [at] : [])
    let from = 0
    for (const start of starts) {
      const size = this._messages.slice(start).reduce((sum, message) => sum + estimateTokens(message.content), 0)
      from = start
      if (size <= this._historyTokens) { break }
    }
    return this._messages.slice(from)
  }

  async ask(question: string, options: AskOptions = {}): Promise<void> {

    const text = question.trim()
    if (!text) { return }
    if (!this._port) { this._patch({ notice: 'Choose a model first.' }); return }
    if (this.state.busy) { this._patch({ notice: 'Wait for the answer, or cancel it, before asking again.' }); return }

    const catalogue = this._scene.catalogue()
    if (catalogue.key !== this._contextKey) { this.contextChanged(catalogue.key) }

    const thinking = options.thinking ?? this.state.thinking
    const id = ++this._turnIds
    const turn: Turn = { id, question: text, status: 'thinking', text: '', parts: [], toolCalls: [], modelCalls: [], trace: [], thinking, briefTokens: 0, startedAt: this._now() }
    this._patch({ turns: [...this.state.turns, turn], busy: true, thinking: false, notice: undefined })

    const stopped = this._budget.startTurn()
    if (stopped) { this._end(id, 'failed', stopped); return }

    const brief = buildBrief(this._scene.facts(), (ref) => this._handles.name(ref))
    this._patchTurn(id, () => ({ briefTokens: brief.tokens }))
    this._trace(id, 'TurnStarted', { briefTokens: brief.tokens, thinking })

    const mark = this._messages.length
    const generation = this._generation
    this._messages.push({ role: 'user', content: `${text}\n\n${options.short ? SHORT_ANSWER + '\n\n' : ''}${brief.text}` })
    const abort = new AbortController()
    this._abort = abort

    try {
      const answer = await this._loop(id, systemPrompt(catalogue), thinking, abort.signal)
      this._end(id, 'answered', undefined, answer)
    } catch (err) {
      if (generation === this._generation) { this._messages.length = mark }
      if (err instanceof Cancelled || abort.signal.aborted) { this._end(id, 'cancelled', 'Cancelled') } else { this._end(id, 'failed', (err as Error).message) }
    } finally {
      if (this._abort === abort) { this._abort = undefined }
      this._approve = undefined
      if (this._resetAfterTurn && generation === this._generation) {
        const last = this.state.turns.slice(-1)
        this.reset('The new context is open, so the conversation started again.')
        this._contextKey = this._scene.catalogue().key
        this._patch({ turns: last })
      }
    }
  }

  private _end(id: number, status: TurnStatus, reason?: string, parts?: AnswerPart[]): void {
    this._patchTurn(id, () => ({ status, reason, endedAt: this._now(), ...(parts ? { parts } : {}) }))
    this._trace(id, status === 'answered' ? 'TurnAnswered' : status === 'cancelled' ? 'TurnCancelled' : 'TurnFailed', reason ? { reason } : undefined)
    this._patch({ busy: false, approval: undefined })
  }

  private async _loop(id: number, system: string, thinking: boolean, signal: AbortSignal): Promise<AnswerPart[]> {

    const port = this._port as ModelPort
    const results: string[] = []
    const refusals = new Map<string, string>()
    // One question asks for a change once: a write the viewer has answered is not put to them again.
    const writes = new Map<string, ToolOutcome>()
    let corrected = false
    const stop = (why: string): Error => {
      const listed = [...new Set(refusals.values())]
      return new Error(`Stopped: ${why}.${listed.length ? ` Refused: ${listed.join('; ')}.` : ''}`)
    }
    const notRun = (rest: ModelToolCall[], why: string): void => rest.forEach((call) => this._messages.push({ role: 'tool', callId: call.callId, name: call.name, content: JSON.stringify({ ok: false, reason: `not run: ${why}` }) }))

    for (;;) {
      if (signal.aborted) { throw new Cancelled() }
      const over = this._budget.modelCall()
      if (over) { throw stop(over) }

      const { text, calls } = await this._call(id, port, system, thinking, signal)
      this._messages.push({ role: 'assistant', content: text, ...(calls.length ? { toolCalls: calls } : {}) })

      if (!calls.length) {
        if (this._isWrittenCall(text)) {
          if (corrected) { throw stop('the model wrote a tool call as text instead of making it') }
          corrected = true
          this._patchTurn(id, () => ({ text: '' }))
          this._messages.push({ role: 'user', content: CORRECTION })
          continue
        }
        if (text.trim()) { return parseAnswer(text.trim(), this._handles, (ref) => this._scene.exists(ref), (ref) => this._scene.title(ref)) }
        const fallback = results.length ? `The model gave no answer. The tools returned: ${results.join(' ')}` : 'The model gave no answer.'
        return [{ type: 'text', text: fallback }]
      }
      let ends: string | undefined
      for (const [at, call] of calls.entries()) {
        const over = this._budget.toolCall()
        if (over) {
          notRun(calls.slice(at), over)
          throw stop(over)
        }
        const spec = this._specs.find((candidate) => candidate.assistant.name === call.name)
        const proposal = spec?.risk === 'write' ? proposalOf(spec, call.arguments, this._scene.catalogue()) : undefined
        const write = proposal && stableJson(proposal)
        const answered = write === undefined ? undefined : writes.get(write)
        if (answered?.ok) {
          this._messages.push({ role: 'tool', callId: call.callId, name: call.name, content: JSON.stringify({ ok: true, result: answered.result, note: 'This was already proposed and answered; nothing more was asked for. Tell the viewer this result.' }) })
          continue
        }
        const outcome = await this._toolCall(id, call, signal)
        if (write !== undefined && outcome.ok) { writes.set(write, outcome) }
        if (outcome.ok) { results.push(outcome.summary) }
        this._messages.push({ role: 'tool', callId: call.callId, name: call.name, content: resultText(outcome) })
        if (!outcome.ok && outcome.reason !== DECLINED) {
          const key = `${call.name}\n${stableJson(call.arguments)}\n${outcome.reason}`
          if (refusals.has(key)) {
            notRun(calls.slice(at + 1), 'the same call was refused twice')
            throw stop('the model repeated a call that was refused')
          }
          refusals.set(key, `${call.name}: ${outcome.reason.slice(0, REFUSAL_CHARS)}`)
        }
        if (outcome.ok && outcome.endsConversation) { ends = outcome.summary }
      }
      if (ends) {
        this._resetAfterTurn = true
        return [{ type: 'text', text: ends }]
      }
    }
  }

  // A line that opens with a tool's name and one of its own arguments being given a value. An answer that lists what the
  // tools do has names and brackets too, but no values.
  private _isWrittenCall(text: string): boolean {
    return this._specs.some(({ assistant }) => {
      const args = Object.keys(assistant.input.shape).join('|')
      return !!args && new RegExp(`(^|\\n)[<\`\\s]*(call:)?${assistant.name}\\s*[{(]?\\s*["']?(${args})["']?\\s*[:=]`).test(text)
    })
  }

  private async _call(id: number, port: ModelPort, system: string, thinking: boolean, signal: AbortSignal) {

    const started = this._now()
    this._trace(id, 'ModelCallStarted', { model: this.state.connection?.model })
    this._patchTurn(id, () => ({ status: 'thinking' }))
    let text = ''
    const calls: ModelToolCall[] = []
    const usage: { inputTokens?: number, outputTokens?: number, cachedTokens?: number } = {}
    let failure: ModelEvent & { type: 'error' } | undefined

    const stream = port.stream({ system, messages: this._window(), tools: this._modelTools, options: { thinking, maxTokens: this._budget.remainingOutput() } }, signal)
    for await (const event of stream) {
      if (signal.aborted) { throw new Cancelled() }
      if (event.type === 'text') {
        text += event.delta
        this._patchTurn(id, (turn) => ({ text: turn.text + event.delta }))
      } else if (event.type === 'tool_call') {
        calls.push({ callId: event.callId, name: event.name, arguments: event.arguments })
      } else if (event.type === 'usage') {
        Object.assign(usage, Object.fromEntries(Object.entries(event).filter(([key, value]) => key !== 'type' && value !== undefined)))
      } else if (event.type === 'error') {
        failure = event
      }
    }
    if (signal.aborted) { throw new Cancelled() }

    const ms = this._now() - started
    const output = usage.outputTokens ?? estimateTokens(text)
    this._budget.output(output)
    const view: ModelCallView = { model: this.state.connection?.model ?? port.id, ms, ...usage }
    this._patchTurn(id, (turn) => ({ modelCalls: [...turn.modelCalls, view], text: calls.length ? '' : turn.text }))
    this._patch({ usage: { inputTokens: this.state.usage.inputTokens + (usage.inputTokens ?? 0), outputTokens: this.state.usage.outputTokens + output } })
    this._trace(id, 'ModelCallFinished', { ms, ...usage, toolCalls: calls.length })
    if (failure) { throw new Error(`The model failed: ${failure.message}`) }
    return { text, calls }
  }

  private async _toolCall(id: number, call: ModelToolCall, signal: AbortSignal): Promise<ToolOutcome> {

    const spec = this._specs.find((candidate) => candidate.assistant.name === call.name)
    const args = (call.arguments && typeof call.arguments === 'object' ? call.arguments : {}) as Record<string, unknown>
    const view: ToolCallView = { callId: call.callId, tool: call.name, title: spec?.title ?? call.name, risk: spec?.risk ?? 'read', args, status: 'running' }
    this._patchTurn(id, (turn) => ({ toolCalls: [...turn.toolCalls, view] }))
    this._trace(id, 'ToolCallProposed', { callId: call.callId, tool: call.name })

    const refuse = (reason: string): ToolOutcome => {
      this._patchCall(id, call.callId, { status: 'refused', outcome: reason })
      this._trace(id, 'ToolCallRefused', { callId: call.callId, reason })
      return { ok: false, reason }
    }

    if (!spec) { return refuse(`there is no tool ${call.name}; the tools are ${this._specs.map((s) => s.assistant.name).join(', ')}`) }
    const checked = checkToolCall(spec, call.arguments, this._handles, { catalogue: this._scene.catalogue(), facts: this._scene.facts(), exists: (ref) => this._scene.exists(ref), actionsOf: (ref) => this._scene.actionsOf(ref) })
    if (!checked.ok) { return refuse(checked.reason) }

    const decision = this._policy.decide(spec.id, spec.risk)
    if (decision === 'ask') {
      const { summary, details } = this.describe(spec, checked.args, checked.ref)
      this._patchCall(id, call.callId, { status: 'awaiting approval' })
      this._patchTurn(id, () => ({ status: 'awaiting approval' }))
      const approval = await new Promise<Approval | 'cancel'>((resolve) => {
        this._approve = resolve
        this._patch({ approval: { turn: id, callId: call.callId, tool: call.name, title: spec.title, summary, details } })
      })
      this._approve = undefined
      this._patch({ approval: undefined })
      if (approval === 'cancel' || signal.aborted) {
        this._patchCall(id, call.callId, { status: 'not run', outcome: 'cancelled' })
        throw new Cancelled()
      }
      if (approval === 'skip') {
        this._patchCall(id, call.callId, { status: 'declined', outcome: 'The viewer declined' })
        this._trace(id, 'ToolCallDeclined', { callId: call.callId })
        return { ok: false, reason: DECLINED }
      }
      this._policy.record(spec.id, approval)
      this._trace(id, 'ToolCallApproved', { callId: call.callId, always: approval === 'always' })
    }

    if (signal.aborted) {
      this._patchCall(id, call.callId, { status: 'not run', outcome: 'cancelled' })
      throw new Cancelled()
    }

    this._patchTurn(id, () => ({ status: 'running tool' }))
    this._patchCall(id, call.callId, { status: 'running' })
    const started = this._now()
    let outcome: ToolOutcome
    this._opening = spec.id === 'open_context'
    try {
      outcome = await this._tools.run({ callId: call.callId, spec, args: checked.args, ref: checked.ref, name: (ref) => this._handles.name(ref) }, signal)
    } catch (err) {
      outcome = { ok: false, reason: (err as Error).message }
    } finally {
      this._opening = false
    }
    const ms = this._now() - started
    if (outcome.ok && outcome.undo && decision === 'run-undoable') {
      this._history.push(outcome.undo)
      this._patch({ undoable: this._history.list().map(({ callId: undoId, label }) => ({ callId: undoId, label })) })
    }
    this._patchCall(id, call.callId, { status: outcome.ok ? 'done' : 'failed', outcome: outcome.ok ? outcome.summary : outcome.reason, ms })
    this._trace(id, 'ToolCallExecuted', { callId: call.callId, ok: outcome.ok, ms })
    return outcome
  }
}
