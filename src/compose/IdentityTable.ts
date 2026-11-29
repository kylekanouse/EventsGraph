export interface IdentityEvent {
  type: 'merged' | 'split'
  entityType: string
  // merged: `from` became an alias of `into`. split: `into` was cut out of `from`, which lives on.
  from: string
  into: string
}

export interface Assignment {
  idOf: Map<string, string>
  events: IdentityEvent[]
}

const MAX_ABSENT_ALIASES: number = 20000

const slot = (type: string, key: string): string => `${type}\u0000${key}`

/**
 * IdentityTable
 *
 * @description Stable keys for entities whose source keys get matched and unmatched. A new entity is keyed by the
 *              first source key of its group; every source key is remembered as an alias of the key it was given, so
 *              the same source key comes back to the same entity after a retraction. When groups join, the oldest
 *              key survives; when one splits, the part holding the key's origin keeps it. Pure apart from its own
 *              memory, and deterministic given the same sequence of assignments.
 */

export default class IdentityTable {

  private _alias    : Map<string, string>   = new Map()

  private _born     : Map<string, number>   = new Map()

  private _origin   : Map<string, string>   = new Map()

  private _births   : number                = 0

  private _maxAbsent: number

  constructor(maxAbsent: number = MAX_ABSENT_ALIASES) {
    this._maxAbsent = maxAbsent
  }

  clone(): IdentityTable {
    const copy = new IdentityTable(this._maxAbsent)
    copy._alias = new Map(this._alias)
    copy._born = new Map(this._born)
    copy._origin = new Map(this._origin)
    copy._births = this._births
    return copy
  }

  aliasOf(type: string, key: string): string | undefined { return this._alias.get(slot(type, key)) }

  private _birth(type: string, origin: string, taken: Set<string>): string {
    let key = origin, n = 1
    while (taken.has(key) || (this._born.has(slot(type, key)) && this._origin.get(slot(type, key)) !== origin)) { key = `${origin}#${++n}` }
    if (!this._born.has(slot(type, key))) {
      this._born.set(slot(type, key), ++this._births)
      this._origin.set(slot(type, key), origin)
    }
    return key
  }

  /**
   * assign
   *
   * @description Keys every present source key of one entity type. `groups` lists the source keys a resolver says
   *              are one entity, each group's preferred key first; a key in no group stands alone. A key named in two
   *              groups stays with the first.
   */

  assign(type: string, groups: ReadonlyArray<ReadonlyArray<string>>): Assignment {

    const seen = new Set<string>()
    const clean = groups.map((group) => group.filter((key) => !seen.has(key) && (seen.add(key), true))).filter((group) => group.length)

    const claimsOf = clean.map((group) => [...new Set(group.flatMap((key) => this.aliasOf(type, key) ?? []))])
    const claimants = new Map<string, number[]>()
    claimsOf.forEach((claims, g) => claims.forEach((id) => claimants.set(id, [...(claimants.get(id) ?? []), g])))

    const ownerOf = new Map<string, number>()
    claimants.forEach((gs, id) => {
      const origin = this._origin.get(slot(type, id))
      const holder = gs.find((g) => origin !== undefined && clean[g].includes(origin))
      ownerOf.set(id, holder ?? gs[0])
    })

    const age = (id: string): number => this._born.get(slot(type, id)) ?? Number.MAX_SAFE_INTEGER
    const events: IdentityEvent[] = []
    const keyOfGroup: string[] = new Array(clean.length)
    const taken = new Set<string>()

    clean.forEach((_group, g) => {
      const owned = claimsOf[g].filter((id) => ownerOf.get(id) === g).sort((a, b) => age(a) - age(b) || a.localeCompare(b))
      if (owned.length) {
        keyOfGroup[g] = owned[0]
        taken.add(owned[0])
        owned.slice(1).forEach((from) => events.push({ type: 'merged', entityType: type, from, into: owned[0] }))
      }
    })

    clean.forEach((group, g) => {
      if (keyOfGroup[g] !== undefined) { return }
      keyOfGroup[g] = this._birth(type, group[0], taken)
      taken.add(keyOfGroup[g])
      claimsOf[g].forEach((from) => { if (ownerOf.get(from) !== g) { events.push({ type: 'split', entityType: type, from, into: keyOfGroup[g] }) } })
    })

    const idOf = new Map<string, string>()
    clean.forEach((group, g) => group.forEach((key) => {
      idOf.set(key, keyOfGroup[g])
      this._alias.delete(slot(type, key))
      this._alias.set(slot(type, key), keyOfGroup[g])
    }))

    this._forgetAbsent(type, seen)
    return { idOf, events }
  }

  // Aliases of keys no longer present are kept, so a reconnecting source finds its entities again, up to a bound.
  private _forgetAbsent(type: string, present: Set<string>): void {
    const prefix = `${type}\u0000`
    const absent = [...this._alias.keys()].filter((s) => s.startsWith(prefix) && !present.has(s.slice(prefix.length)))
    const excess = absent.length - this._maxAbsent
    for (let i = 0; i < excess; i++) { this._alias.delete(absent[i]) }
    if (excess <= 0) { return }
    const live = new Set(this._alias.values())
    ;[...this._born.keys()].filter((s) => s.startsWith(prefix) && !live.has(s.slice(prefix.length))).forEach((s) => {
      this._born.delete(s)
      this._origin.delete(s)
    })
  }
}

// The events a delta from `before` to `after` can carry: a merged id leaves while its survivor stays, and both ends
// of a split remain. Others are not visible in the graph, such as a merge of two entities neither projected.
export const deliverable = (events: ReadonlyArray<IdentityEvent>, before: ReadonlySet<string>, after: ReadonlySet<string>): Array<Pick<IdentityEvent, 'type' | 'from' | 'into'>> => {
  const seen = new Set<string>()
  return events.flatMap((event) => {
    const fits = event.type === 'merged'
      ? before.has(event.from) && !after.has(event.from) && after.has(event.into)
      : after.has(event.from) && after.has(event.into)
    const key = `${event.type}:${event.from}:${event.into}`
    if (!fits || event.from === event.into || seen.has(key)) { return [] }
    seen.add(key)
    return [{ type: event.type, from: event.from, into: event.into }]
  })
}
