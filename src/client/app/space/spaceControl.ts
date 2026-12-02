import { Id, SceneRenderer, Unsubscribe } from '../../engine/scene/SceneRenderer'
import { Coordinates, Placement, extentOf, pinsAxes, place } from './systems'
import { CompleteView as ViewSpec } from '../../../contract'

export interface SpaceControl {
  setView(view: ViewSpec | undefined): void
  dispose(): void
}

const SHELL_MARGIN: number = 1.25

type Placer = Pick<SceneRenderer, 'record' | 'nodes' | 'constrain' | 'unpin' | 'pull' | 'setForces' | 'on'>

/**
 * spaceControl
 *
 * @description Keeps every node where the current view's space puts it: constraints and pulls for the nodes it can
 *              place, the unplaced rule for the rest, and centring off while the space pins axes. Follows nodes as
 *              they arrive and change. Without a view, every node is left to the layout.
 */

export const spaceControl = (renderer: Placer, coordinatesOf: (id: Id) => Coordinates = () => ({})): SpaceControl => {

  let view: ViewSpec | undefined
  const applied = new Map<Id, string>()

  const placementOf = (id: Id): Placement | undefined => {
    if (!view) { return undefined }
    const found = place(view.space, renderer.record(id)?.attrs as Record<string, unknown> | undefined, coordinatesOf(id))
    if (found || view.unplaced !== 'shell') { return found }
    return { constrain: {}, pull: { radius: extentOf(view.space).radius * SHELL_MARGIN } }
  }

  const apply = (id: Id): void => {
    const placement = placementOf(id)
    const key = placement ? JSON.stringify(placement) : ''
    if (applied.get(id) === key || (!placement && !applied.has(id))) { return }
    if (placement) {
      renderer.constrain(id, placement.constrain)
      renderer.pull(id, placement.pull)
      applied.set(id, key)
    } else {
      renderer.unpin(id)
      renderer.pull(id, undefined)
      applied.delete(id)
    }
  }

  const applyAll = (): void => { for (const handle of renderer.nodes()) { apply(handle.id) } }

  const offs: Unsubscribe[] = [
    renderer.on('loaded', () => { applied.clear(); applyAll() }),
    renderer.on('changed', ({ changes }) => {
      changes.removedNodes.forEach((id) => applied.delete(id))
      ;[...changes.addedNodes, ...changes.updatedNodes].forEach(apply)
    }),
  ]

  return {
    setView: (next: ViewSpec | undefined): void => {
      view = next
      renderer.setForces({ center: !next || !pinsAxes(next.space) })
      applyAll()
    },
    dispose: (): void => { offs.forEach((off) => off()) },
  }
}
