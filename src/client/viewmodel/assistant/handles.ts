import { LINK_HANDLE, NODE_HANDLE } from '../../../contract/tools'
import { EntityRef, isNodeRef, refKey } from '../refs'

export type HandleLookup = { ok: true, ref: EntityRef } | { ok: false, reason: string }

/**
 * HandleTable
 *
 * @description Short names for entities within one conversation: n1, n2, … for nodes and l1, l2, … for links, given
 *              on first mention and kept for the conversation's life. A handle whose entity has left the scene
 *              says so; it never comes to mean another entity.
 */

export default class HandleTable {

  private _byKey  : Map<string, string>     = new Map()

  private _byName : Map<string, EntityRef>  = new Map()

  private _nodes  : number                  = 0

  private _links  : number                  = 0

  name(ref: EntityRef): string {
    const key = refKey(ref)
    const known = this._byKey.get(key)
    if (known) { return known }
    const name = isNodeRef(ref) ? `n${++this._nodes}` : `l${++this._links}`
    this._byKey.set(key, name)
    this._byName.set(name, isNodeRef(ref) ? { node: ref.node } : { link: { ...ref.link } })
    return name
  }

  peek(ref: EntityRef): string | undefined { return this._byKey.get(refKey(ref)) }

  ref(name: string): EntityRef | undefined { return this._byName.get(name) }

  resolve(name: string, kind: 'node' | 'link', exists: (ref: EntityRef) => boolean): HandleLookup {
    const pattern = kind === 'node' ? NODE_HANDLE : LINK_HANDLE
    if (!pattern.test(name)) { return { ok: false, reason: `${name} is not a ${kind} handle; ${kind} handles look like ${kind === 'node' ? 'n12' : 'l3'}` } }
    const ref = this._byName.get(name)
    if (!ref) { return { ok: false, reason: `${name} names nothing yet; use a handle from the scene data or a tool result, or call find` } }
    if (!exists(ref)) { return { ok: false, reason: `${name} is no longer in the scene` } }
    return { ok: true, ref }
  }

  get size(): number { return this._byKey.size }
}
