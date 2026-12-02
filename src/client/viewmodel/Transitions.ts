import { Activity, Health, transitionOf } from '../../contract'

// How long a derived transition waits for the source's own occurrence on the same entity. Provisional, until tested
// with people (sound §10 item 2).
export const TRANSITION_WINDOW_MS: number = 2000

interface Pending {
  activity: Activity
  due: number
}

/**
 * Transitions
 *
 * @description The viewer's own occurrences for changes of health. A delta that worsens a node into warning or
 *              critical derives an onset; a return to ok, its recovery. Each waits out a short window, and is dropped if
 *              the source declares an occurrence with a direction for the same node within it, before or after: the
 *              source's account is richer (sound §4). Snapshots never derive transitions.
 */

export default class Transitions {

  private _pending: Pending[] = []

  // When each node last had a declared occurrence with a direction.
  private _declared: Map<string, number> = new Map()

  private _n: number = 0

  private _now: () => number

  constructor(now: () => number = Date.now) {
    this._now = now
  }

  changed(node: string, before: Health | undefined, after: Health | undefined): void {
    const transition = transitionOf(before, after)
    if (!transition) { return }
    const now = this._now()
    const declaredAt = this._declared.get(node)
    if (declaredAt !== undefined && now - declaredAt <= TRANSITION_WINDOW_MS) { return }
    this._pending = this._pending.filter((pending) => pending.activity.node !== node)
    this._pending.push({ due: now + TRANSITION_WINDOW_MS, activity: { id: `transition-${++this._n}`, kind: transition.kind, at: new Date(now).toISOString(), node, outcome: transition.outcome } })
  }

  declared(node: string): void {
    this._declared.set(node, this._now())
    this._pending = this._pending.filter((pending) => pending.activity.node !== node)
  }

  // Derived occurrences whose window has passed, oldest first.
  due(): Activity[] {
    const now = this._now()
    const ready = this._pending.filter((pending) => pending.due <= now)
    if (!ready.length) { return [] }
    this._pending = this._pending.filter((pending) => pending.due > now)
    ;[...this._declared].forEach(([node, at]) => { if (now - at > TRANSITION_WINDOW_MS) { this._declared.delete(node) } })
    return ready.map((pending) => pending.activity)
  }

  reset(): void {
    this._pending = []
    this._declared.clear()
  }
}
