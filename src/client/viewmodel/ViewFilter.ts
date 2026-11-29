import type { NodeState } from '../engine/scene/SceneRenderer'
import type { SceneReader } from './SceneReader'
import { EntityRef, isNodeRef } from './refs'
import { Store, createStore } from './store'

export interface ViewFilterState {
  // Kinds hidden from the scene; '' stands for nodes without a kind.
  hiddenKinds: ReadonlySet<string>
  // One entity and its neighbours stay bright; everything else is dimmed.
  isolate?: EntityRef
}

/**
 * ViewFilter
 *
 * @description What the viewer chose to see: kinds hidden, and an isolated entity with its neighbours. Turns that,
 *              with the selection, into each node's drawing state.
 */

export default class ViewFilter {

  readonly store: Store<ViewFilterState> = createStore<ViewFilterState>({ hiddenKinds: new Set() })

  get state(): ViewFilterState { return this.store.get() }

  subscribe(listener: (state: ViewFilterState) => void): () => void { return this.store.subscribe(listener) }

  setHidden(kind: string, hidden: boolean): void {
    const next = new Set(this.state.hiddenKinds)
    if (hidden) { next.add(kind) } else { next.delete(kind) }
    this.store.set({ ...this.state, hiddenKinds: next })
  }

  // Shows only `kinds`; null shows every kind.
  showOnly(kinds: string[] | null, present: Iterable<string>): void {
    const shown = kinds ? new Set(kinds) : undefined
    this.store.set({ ...this.state, hiddenKinds: new Set(shown ? [...present].filter((kind) => !shown.has(kind)) : []) })
  }

  isolate(ref: EntityRef | undefined): void { this.store.set({ ...this.state, isolate: ref }) }

  reset(): void { this.store.set({ hiddenKinds: new Set() }) }

  isHidden(kind: string | undefined): boolean { return this.state.hiddenKinds.has(kind ?? '') }

  // The state every node should be drawn in. Hidden wins over everything; the selected node is active.
  states(reader: Pick<SceneReader, 'nodes' | 'neighbours'>, selected?: EntityRef): Map<string, NodeState> {
    const { isolate } = this.state
    const bright = new Set<string>()
    if (isolate) {
      const ends = isNodeRef(isolate) ? [isolate.node] : [isolate.link.source, isolate.link.target]
      ends.forEach((id) => { bright.add(id); for (const n of reader.neighbours(id)) { if (isNodeRef(isolate)) { bright.add(n) } } })
    }
    const out = new Map<string, NodeState>()
    for (const node of reader.nodes()) {
      let state: NodeState = 'default'
      if (this.isHidden(node.kind)) { state = 'hidden' } else if (selected && isNodeRef(selected) && selected.node === node.id) { state = 'active' } else if (isolate && !bright.has(node.id)) { state = 'dimmed' }
      out.set(node.id, state)
    }
    return out
  }
}
