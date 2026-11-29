import type { NodeState } from '../engine/scene/SceneRenderer'
import type { SceneReader } from './SceneReader'
import { EntityRef, isNodeRef } from './refs'
import { Store, createStore } from './store'

export interface ViewFilterState {
  // One entity and its neighbours stay bright; everything else is dimmed.
  isolate?: EntityRef
}

/**
 * ViewFilter
 *
 * @description An isolated entity with its neighbours. Turns that, with the selection and what the layers hide,
 *              into each node's drawing state.
 */

export default class ViewFilter {

  readonly store: Store<ViewFilterState> = createStore<ViewFilterState>({})

  get state(): ViewFilterState { return this.store.get() }

  subscribe(listener: (state: ViewFilterState) => void): () => void { return this.store.subscribe(listener) }

  isolate(ref: EntityRef | undefined): void { this.store.set({ ...this.state, isolate: ref }) }

  reset(): void { this.store.set({}) }

  // Hidden wins over everything; the selected node is active.
  states(reader: Pick<SceneReader, 'nodes' | 'neighbours'>, selected: EntityRef | undefined, hidden: (id: string) => boolean): Map<string, NodeState> {
    const { isolate } = this.state
    const bright = new Set<string>()
    if (isolate) {
      const ends = isNodeRef(isolate) ? [isolate.node] : [isolate.link.source, isolate.link.target]
      ends.forEach((id) => { bright.add(id); for (const n of reader.neighbours(id)) { if (isNodeRef(isolate)) { bright.add(n) } } })
    }
    const out = new Map<string, NodeState>()
    for (const node of reader.nodes()) {
      let state: NodeState = 'default'
      if (hidden(node.id)) { state = 'hidden' } else if (selected && isNodeRef(selected) && selected.node === node.id) { state = 'active' } else if (isolate && !bright.has(node.id)) { state = 'dimmed' }
      out.set(node.id, state)
    }
    return out
  }
}
