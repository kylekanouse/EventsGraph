import { Gap, IDENTITY_SLOTS } from '../../contract'
import { Store, createStore } from './store'

// A control as the server lists it; params is the JSON Schema its arguments must meet.
export interface ListedControl {
  id: string
  label: string
  description?: string
  params?: { properties?: Record<string, { type?: string, title?: string, enum?: unknown[] }>, required?: string[] }
}

export interface ControlListing {
  oracle: string
  context: string
  controls: ListedControl[]
}

export type Answer<T> = { ok: true, value: T } | { ok: false, status: number, reason: string }

export interface OperatorPort {
  list(token: string): Promise<Answer<ControlListing[]>>
  run(token: string, oracle: string, context: string, control: string, params: Record<string, unknown>): Promise<Answer<string>>
  gaps(token: string): Promise<Answer<Gap[]>>
  // Reads every source's manifest again and answers with the gaps afterwards.
  refresh(token: string): Promise<Answer<{ ready: number, total: number, gaps: Gap[] }>>
  // Reads the sources file and the ontology file again and answers with what changed, then as refresh does.
  reload(token: string): Promise<Answer<{ changes: ConfigurationChanges, ready: number, total: number, gaps: Gap[] }>>
}

export interface ConfigurationChanges {
  added: string[]
  removed: string[]
  replaced: string[]
  kept: string[]
  ontology: boolean
}

export const describeChanges = (changes: ConfigurationChanges): string => {
  const parts = [
    changes.added.length ? `added ${changes.added.join(', ')}` : '',
    changes.replaced.length ? `replaced ${changes.replaced.join(', ')}` : '',
    changes.removed.length ? `removed ${changes.removed.join(', ')}` : '',
    changes.ontology ? 'took up the changed ontology' : '',
  ].filter(Boolean)
  return parts.length ? `Reloaded: ${parts.join('; ')}` : 'Reloaded: nothing changed'
}

export interface TokenStore {
  load(): string | undefined
  save(token: string | undefined): void
}

// One way to run a control: the control, and the value for its one enumerated parameter, if it has one.
export interface OperatorChoice {
  key: string
  oracle: string
  context: string
  control: string
  label: string
  description?: string
  params: Record<string, unknown>
}

export interface OperatorState {
  // Offered only where the page was opened for an operator.
  offered: boolean
  signedIn: boolean
  choices: OperatorChoice[]
  // What the sources leave viewers to guess; listed for the operator to close.
  gaps: Gap[]
  busy: boolean
  note?: { kind: 'info' | 'error', text: string }
}

// A control whose only parameter is a required enumeration is one choice per value; one without parameters is one
// choice; anything else needs a form this menu does not have, and is left out.
export const choicesOf = (listings: ControlListing[]): OperatorChoice[] => listings.flatMap(({ oracle, context, controls }) => controls.flatMap((control): OperatorChoice[] => {
  const base = { oracle, context, control: control.id, description: control.description }
  const names = Object.keys(control.params?.properties ?? {})
  if (!names.length) { return [{ ...base, key: `${oracle}/${context}/${control.id}`, label: control.label, params: {} }] }
  const [name] = names, values = control.params?.properties?.[name]?.enum
  if (names.length !== 1 || !Array.isArray(values)) { return [] }
  return values.map((value) => ({ ...base, key: `${oracle}/${context}/${control.id}/${String(value)}`, label: `${control.label}: ${String(value)}`, params: { [name]: value } }))
}))

export const describeGap = (gap: Gap): string => {
  if (gap.of === 'ingredient') {
    const from = gap.couldSupply.slice(0, 3).map((s) => `${s.oracle}/${s.context} (${s.type})`).join(', ')
    return `${gap.type}: ${gap.facet} is required but no field says ${gap.role}${from ? `; ${from} could supply it` : ''}`
  }
  if (gap.of === 'role') { return `${gap.type}: ${gap.properties.join(', ')} all say ${gap.role}; pair one, or viewers take the first` }
  if (gap.kind === 'wrapped') { return `${gap.type}: identity ${gap.declared} is past the palette's ${IDENTITY_SLOTS} slots, so it draws as ${gap.drawn}` }
  const where = `${gap.oracle}/${gap.context}`
  if (gap.of === 'identity') {
    const proposal = gap.proposal.map((entry) => `${entry.type} identity ${entry.identity}`).join(', ')
    return `${where}: ${gap.types.join(', ')} share identity colour ${gap.slot}; ${proposal ? `declare ${proposal}` : 'every slot is taken in this context'}`
  }
  if (gap.of === 'field') { return `${where}: ${gap.entity} field ${gap.property} has no description, so viewers guess what it means` }
  if (gap.of === 'outcome') { return `${where}: ${gap.occurrence} declares no outcome, so viewers take it as ok` }
  return `${where}: its manifest's ${gap.channel} (${gap.count} ${gap.count === 1 ? 'rule' : 'rules'}) is no longer read; instead, ${gap.instead}`
}

/**
 * OperatorConsole
 *
 * @description The operator's controls in the browser. The operator signs in with the token the server was started
 *              with; it is kept for the browser session only. A token the server refuses signs the operator out.
 *              Viewers who are not the operator never see it.
 */

export default class OperatorConsole {

  readonly store: Store<OperatorState>

  private _port: OperatorPort

  private _tokens: TokenStore

  constructor(port: OperatorPort, tokens: TokenStore, offered: boolean) {
    this._port = port
    this._tokens = tokens
    this.store = createStore<OperatorState>({ offered: offered || !!tokens.load(), signedIn: false, choices: [], gaps: [], busy: false })
  }

  get state(): OperatorState { return this.store.get() }

  private _patch(patch: Partial<OperatorState>): void { this.store.set({ ...this.state, ...patch }) }

  async resume(): Promise<void> {
    const token = this._tokens.load()
    if (token) { await this.signIn(token) }
  }

  async signIn(token: string): Promise<boolean> {
    this._patch({ busy: true, note: undefined })
    const answer = await this._port.list(token)
    if (!answer.ok) {
      this._tokens.save(undefined)
      this._patch({ busy: false, signedIn: false, choices: [], note: { kind: 'error', text: answer.status === 404 ? 'Operator controls are off on this server' : answer.reason } })
      return false
    }
    this._tokens.save(token)
    const gaps = await this._port.gaps(token)
    this._patch({ busy: false, signedIn: true, offered: true, choices: choicesOf(answer.value), gaps: gaps.ok ? gaps.value : [] })
    return true
  }

  signOut(): void {
    this._tokens.save(undefined)
    this._patch({ signedIn: false, choices: [], gaps: [], note: undefined })
  }

  async run(choice: OperatorChoice): Promise<void> {
    const token = this._tokens.load()
    if (!token) { this.signOut(); return }
    this._patch({ busy: true, note: undefined })
    const answer = await this._port.run(token, choice.oracle, choice.context, choice.control, choice.params)
    if (!answer.ok && answer.status === 401) { this.signOut() }
    this._patch({ busy: false, note: answer.ok ? { kind: 'info', text: answer.value } : { kind: 'error', text: answer.reason } })
  }

  async refresh(): Promise<void> {
    const token = this._tokens.load()
    if (!token) { this.signOut(); return }
    this._patch({ busy: true, note: undefined })
    const answer = await this._port.refresh(token)
    if (!answer.ok && answer.status === 401) { this.signOut() }
    if (!answer.ok) { this._patch({ busy: false, note: { kind: 'error', text: answer.reason } }); return }
    const { ready, total, gaps } = answer.value
    this._patch({ busy: false, gaps, note: { kind: 'info', text: `Read ${ready} of ${total} sources` } })
  }

  async reload(): Promise<void> {
    const token = this._tokens.load()
    if (!token) { this.signOut(); return }
    this._patch({ busy: true, note: undefined })
    const answer = await this._port.reload(token)
    if (!answer.ok && answer.status === 401) { this.signOut() }
    if (!answer.ok) { this._patch({ busy: false, note: { kind: 'error', text: answer.reason } }); return }
    const { changes, ready, total, gaps } = answer.value
    this._patch({ busy: false, gaps, note: { kind: 'info', text: `${describeChanges(changes)}. Read ${ready} of ${total} sources` } })
  }
}
