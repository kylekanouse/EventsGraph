import Node from '../../lib/Node'
import GraphLoadedObserved from '../../lib/observers/GraphLoadedObserved'
import { Id, SceneEvent, SceneRenderer, Unsubscribe } from '../scene/SceneRenderer'

/**
 * LegacyEntityBridge
 *
 * @description Keeps the observer-based client (Node wrappers, stage observers, HUD) in step with the scene's events
 */

export default class LegacyEntityBridge {

  private _renderer         : SceneRenderer

  private _nodes            : Map<Id, Node>         = new Map()

  private _unsubscribe      : Unsubscribe[]

  constructor(renderer: SceneRenderer) {

    this._renderer    = renderer
    this._unsubscribe = [
      renderer.on('loaded', (event: SceneEvent): void => { this._apply(event) }),
      renderer.on('changed', (event: SceneEvent): void => { this._apply(event) }),
    ]
  }

  private _apply(event: SceneEvent): void {

    event.changes.removedNodes.forEach((id: Id): void => {
      this._nodes.get(id)?.destroy()
      this._nodes.delete(id)
    })

    event.changes.addedNodes.concat(event.changes.updatedNodes).forEach((id: Id): void => {
      if (this._nodes.has(id)) { return }
      const handle = this._renderer.node(id)
      if (handle) {
        this._nodes.set(id, new Node(handle, this._renderer).addedToStage() as Node)
      }
    })

    if (event.nodes > 0) {
      GraphLoadedObserved.send({ isLoaded: true, nodeCount: event.nodes })
    }
  }

  node(id: Id): Node | undefined { return this._nodes.get(id) }

  dispose(): void {
    this._unsubscribe.forEach((off: Unsubscribe) => off())
    this._nodes.forEach((node: Node) => node.destroy())
    this._nodes.clear()
  }
}
