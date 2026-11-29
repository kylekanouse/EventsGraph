import IdentityTable, { IdentityEvent } from './IdentityTable'

export type Value = string | number | boolean

export type Props = Record<string, Value>

export interface Ref { type: string, key: string }

export interface EntityFact extends Ref { props: Props }

export interface RelationFact { type: string, from: Ref, to: Ref }

// Everything one source currently says. A source's next contribution replaces its last one.
export interface Contribution {
  entities: EntityFact[]
  relations: RelationFact[]
}

export interface MergeRules {
  // Sources in the order their values win; a source not listed loses to every listed one.
  precedence: string[]
  // The properties checked for conflicts between sources: numbers may differ by this much, anything else not at all.
  tolerance?: Record<string, number>
  // How a property's value is chosen when sources differ: precedence (the default), the latest report, the largest
  // or the smallest number.
  merge?: Record<string, 'precedence' | 'latest' | 'max' | 'min'>
}

export interface Conflict {
  property: string
  values: Record<string, Value>
}

export interface MergedEntity extends Ref {
  id: string
  // The source keys that name this entity now; `key` is its stable key.
  aliases: string[]
  props: Props
  // What each source said, for attribution.
  bySource: Record<string, Props>
  sources: string[]
  conflicts: Conflict[]
  // Named by a relation but asserted by no source.
  stub: boolean
}

export interface MergedRelation {
  id: string
  type: string
  from: string
  to: string
  sources: string[]
}

export const worldId = (ref: Ref): string => `${ref.type}:${ref.key}`

const relationId = (type: string, from: string, to: string): string => `${from}→${to}#${type}`

/**
 * World
 *
 * @description What several sources say, merged by identity: an entity is its type and key, whoever reports it.
 *              Keys a resolver says are one entity are grouped, and each entity keeps a stable key through matches,
 *              splits and retractions; the merges and splits are reported. Each value is kept per source, so the
 *              merged value can say where it came from, and so retracting a source removes exactly what it
 *              contributed. Deterministic, so a server and a browser that feed it the same contributions in the same
 *              order get the same world.
 */

export default class World {

  private _rules          : MergeRules

  private _contributions  : Map<string, Contribution>   = new Map()

  private _reportedAt     : Map<string, number>         = new Map()

  private _identity       : IdentityTable

  private _groups         : Map<string, string[][]>     = new Map()

  private _events         : IdentityEvent[]                = []

  private _cache          : { entities: Map<string, MergedEntity>, relations: Map<string, MergedRelation> } | undefined

  constructor(rules: MergeRules, identity: IdentityTable = new IdentityTable()) {
    this._rules = rules
    this._identity = identity
  }

  get identity(): IdentityTable { return this._identity }

  // `at` is when the source reported this, for properties merged by the latest report.
  set(source: string, contribution: Contribution, at?: number): void {
    this._contributions.set(source, contribution)
    if (at === undefined) { this._reportedAt.delete(source) } else { this._reportedAt.set(source, at) }
    this._cache = undefined
  }

  // Which source keys of a type are one entity, the preferred key of each group first. Replaces the last grouping.
  identify(type: string, groups: string[][]): void {
    this._groups.set(type, groups)
    this._cache = undefined
  }

  // Merges and splits since the last call, by world id.
  takeEvents(): IdentityEvent[] {
    void this._merged
    const events = this._events
    this._events = []
    return events
  }

  retract(source: string): boolean {
    this._reportedAt.delete(source)
    const had = this._contributions.delete(source)
    if (had) { this._cache = undefined }
    return had
  }

  sources(): string[] { return [...this._contributions.keys()] }

  private _rank(source: string): number {
    const i = this._rules.precedence.indexOf(source)
    return i < 0 ? this._rules.precedence.length : i
  }

  private _ordered(sources: Iterable<string>): string[] {
    return [...sources].sort((a, b) => this._rank(a) - this._rank(b) || a.localeCompare(b))
  }

  // `present` is in precedence order, so ties keep the earlier source.
  private _choose(rule: NonNullable<MergeRules['merge']>[string], present: Array<{ source: string, value: Value }>): Value | undefined {
    if (!present.length || rule === 'precedence') { return undefined }
    if (rule === 'latest') {
      return present.reduce((best, next) => (this._reportedAt.get(next.source) ?? -Infinity) > (this._reportedAt.get(best.source) ?? -Infinity) ? next : best).value
    }
    const numbers = present.filter((entry) => typeof entry.value === 'number')
    if (!numbers.length) { return undefined }
    return numbers.reduce((best, next) => (rule === 'max' ? (next.value as number) > (best.value as number) : (next.value as number) < (best.value as number)) ? next : best).value
  }

  private _conflicts(bySource: Record<string, Props>): Conflict[] {
    const keys = new Set(Object.values(bySource).flatMap((props) => Object.keys(props)))
    return [...keys].flatMap((property) => {
      const values: Record<string, Value> = {}
      Object.entries(bySource).forEach(([source, props]) => { if (props[property] !== undefined) { values[source] = props[property] } })
      const present = Object.values(values)
      if (present.length < 2) { return [] }
      const tolerance = this._rules.tolerance?.[property]
      const differs = tolerance !== undefined && present.every((v) => typeof v === 'number')
        ? Math.max(...present as number[]) - Math.min(...present as number[]) > tolerance
        : tolerance !== undefined && new Set(present.map(String)).size > 1
      return differs ? [{ property, values }] : []
    })
  }

  // Every present source key, by type, under its stable key.
  private _assign(): (ref: Ref) => Ref {
    const present = new Map<string, string[]>()
    const note = (ref: Ref): void => { present.set(ref.type, [...(present.get(ref.type) ?? []), ref.key]) }
    this._contributions.forEach((contribution) => {
      contribution.entities.forEach(note)
      contribution.relations.forEach((fact) => { note(fact.from); note(fact.to) })
    })
    const keyOf = new Map<string, Map<string, string>>()
    present.forEach((keys, type) => {
      const here = new Set(keys)
      const groups = (this._groups.get(type) ?? []).map((group) => group.filter((key) => here.has(key)))
      const grouped = new Set(groups.flat())
      const singles = [...here].filter((key) => !grouped.has(key)).map((key) => [key])
      const { idOf, events } = this._identity.assign(type, [...groups, ...singles])
      keyOf.set(type, idOf)
      events.forEach((event) => this._events.push({ ...event, from: worldId({ type, key: event.from }), into: worldId({ type, key: event.into }) }))
    })
    return (ref: Ref): Ref => ({ type: ref.type, key: keyOf.get(ref.type)?.get(ref.key) ?? ref.key })
  }

  private _build(): NonNullable<World['_cache']> {

    const stable = this._assign()
    const asserted = new Map<string, { ref: Ref, bySource: Record<string, Props>, aliases: Set<string> }>()
    const relations = new Map<string, MergedRelation>()

    this._contributions.forEach((contribution, source) => {
      contribution.entities.forEach((fact) => {
        const ref = stable(fact), id = worldId(ref)
        const entry = asserted.get(id) ?? { ref, bySource: {}, aliases: new Set<string>() }
        entry.bySource[source] = { ...entry.bySource[source], ...fact.props }
        entry.aliases.add(fact.key)
        asserted.set(id, entry)
      })
    })

    const entities = new Map<string, MergedEntity>()
    asserted.forEach(({ ref, bySource, aliases }, id) => {
      const sources = this._ordered(Object.keys(bySource))
      const props: Props = {}
      ;[...sources].reverse().forEach((source) => Object.assign(props, bySource[source]))
      Object.entries(this._rules.merge ?? {}).forEach(([property, rule]) => {
        const chosen = this._choose(rule, sources.flatMap((source) => bySource[source][property] === undefined ? [] : [{ source, value: bySource[source][property] }]))
        if (chosen !== undefined) { props[property] = chosen }
      })
      entities.set(id, { ...ref, id, aliases: [...aliases], props, bySource, sources, conflicts: this._conflicts(bySource), stub: false })
    })

    const stub = (source: Ref): string => {
      const ref = stable(source), id = worldId(ref)
      if (!entities.has(id)) { entities.set(id, { ...ref, id, aliases: [source.key], props: {}, bySource: {}, sources: [], conflicts: [], stub: true }) }
      return id
    }

    this._contributions.forEach((contribution, source) => {
      contribution.relations.forEach((fact) => {
        const from = stub(fact.from), to = stub(fact.to), id = relationId(fact.type, from, to)
        const existing = relations.get(id)
        if (existing) {
          if (!existing.sources.includes(source)) { existing.sources = this._ordered([...existing.sources, source]) }
        } else {
          relations.set(id, { id, type: fact.type, from, to, sources: [source] })
        }
      })
    })

    return { entities, relations }
  }

  private get _merged(): NonNullable<World['_cache']> {
    if (!this._cache) { this._cache = this._build() }
    return this._cache
  }

  entity(id: string): MergedEntity | undefined { return this._merged.entities.get(id) }

  entities(type?: string): MergedEntity[] {
    const all = [...this._merged.entities.values()]
    return type === undefined ? all : all.filter((entity) => entity.type === type)
  }

  relations(): MergedRelation[] { return [...this._merged.relations.values()] }

  // The world id an entity named by a source's key has now, if any source asserts or references it.
  idOf(ref: Ref): string | undefined {
    const entities = this._merged.entities
    const id = worldId({ type: ref.type, key: this._identity.aliasOf(ref.type, ref.key) ?? ref.key })
    return entities.has(id) ? id : undefined
  }
}
