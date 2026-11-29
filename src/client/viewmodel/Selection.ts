import { EntityRef, isNodeRef, sameRef } from './refs'
import { Store, createStore } from './store'

export interface SelectionState {
  hovered?: EntityRef
  selected?: EntityRef
  // The details view is open for the selected entity.
  details: boolean
  // Earlier selections, most recent last, so a removed entity's panel can offer the one before.
  previous: EntityRef[]
}

const HISTORY: number = 20

// Which nodes merged into which, from a delta's identity events; a chain of merges ends at its last survivor.
export const mergedInto = (events: ReadonlyArray<{ type: 'merged' | 'split', from: string, into: string }> | undefined): Map<string, string> => {
  const into = new Map<string, string>()
  ;(events ?? []).forEach((event) => { if (event.type === 'merged') { into.set(event.from, event.into) } })
  into.forEach((_survivor, from) => {
    let end = into.get(from) as string
    for (let hops = 0; into.has(end) && hops < into.size; hops++) { end = into.get(end) as string }
    into.set(from, end)
  })
  return into
}

/**
 * Selection
 *
 * @description The one source of truth for what the viewer is pointing at and has selected. Renderers, Find and
 *              the agent all change it here; nothing else holds a selection.
 */

export default class Selection {

  readonly store: Store<SelectionState> = createStore<SelectionState>({ details: false, previous: [] })

  get state(): SelectionState { return this.store.get() }

  subscribe(listener: (state: SelectionState) => void): () => void { return this.store.subscribe(listener) }

  hover(ref: EntityRef | undefined): void {
    if (sameRef(ref, this.state.hovered)) { return }
    this.store.set({ ...this.state, hovered: ref })
  }

  select(ref: EntityRef, options: { details?: boolean } = {}): void {
    const state = this.state
    const details = options.details ?? (sameRef(ref, state.selected) ? state.details : false)
    if (sameRef(ref, state.selected) && details === state.details) { return }
    const previous = (state.selected && !sameRef(ref, state.selected))
      ? [...state.previous.filter((p) => !sameRef(p, state.selected) && !sameRef(p, ref)), state.selected].slice(-HISTORY)
      : state.previous
    this.store.set({ ...state, selected: ref, details, previous })
  }

  clear(): void {
    const state = this.state
    if (!state.selected && !state.details) { return }
    this.store.set({ ...state, selected: undefined, details: false, previous: state.selected ? [...state.previous, state.selected].slice(-HISTORY) : state.previous })
  }

  openDetails(): void {
    if (!this.state.selected || this.state.details) { return }
    this.store.set({ ...this.state, details: true })
  }

  closeDetails(): void {
    if (!this.state.details) { return }
    this.store.set({ ...this.state, details: false })
  }

  // Moves the selection to the node that absorbed it, when a source merges two entities into one.
  follow(into: ReadonlyMap<string, string>): void {
    const selected = this.state.selected
    const survivor = selected && isNodeRef(selected) ? into.get(selected.node) : undefined
    if (survivor) { this.select({ node: survivor }, { details: this.state.details }) }
  }

  // Drops refs that no longer exist from the hover and history; the selection itself stays, so its panel can say
  // the entity was removed.
  forget(exists: (ref: EntityRef) => boolean): void {
    const state = this.state
    const hovered = state.hovered && !exists(state.hovered) ? undefined : state.hovered
    const previous = state.previous.filter(exists)
    if (hovered === state.hovered && previous.length === state.previous.length) { return }
    this.store.set({ ...state, hovered, previous })
  }

  // Selects the next entry of `order` after the selection, wrapping; the first entry when nothing in it is selected.
  step(order: EntityRef[], by: 1 | -1): void {
    if (!order.length) { return }
    const at = order.findIndex((ref) => sameRef(ref, this.state.selected))
    const next = at < 0 ? (by > 0 ? 0 : order.length - 1) : (at + by + order.length) % order.length
    this.select(order[next], { details: this.state.details })
  }

  reset(): void { this.store.set({ details: false, previous: [] }) }
}
