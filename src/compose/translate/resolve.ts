import { AssociationResolver, Resolver, ServiceResolver } from '../../contract'
import { EVENTID_DEFAULTS, associate } from '../association'
import { EntityFact } from '../World'
import { Rekey } from './translate'

export interface Match {
  method: 'service' | 'rule'
  misfit?: number
}

// A service's answer about one entity: its counterpart's identifier, or null for none.
export interface Answer {
  key: string | null
  misfit?: number
}

export interface Resolution {
  // Keys that are one entity, per type, the earlier input's key first.
  groups: Map<string, string[][]>
  matches: Map<string, Match>
}

// The keys a mapping table names alike become one key.
export const rekeyer = (resolvers: ReadonlyArray<Resolver>): Rekey => {
  const tables = new Map<string, Record<string, string>>()
  resolvers.forEach((resolver) => { if (resolver.kind === 'mapping') { tables.set(resolver.type, { ...tables.get(resolver.type), ...resolver.table }) } })
  return (type, key) => tables.get(type)?.[key] ?? key
}

const located = (fact: EntityFact, properties: AssociationResolver['properties']) => {
  const lat = fact.props[properties.lat], lon = fact.props[properties.lon], time = fact.props[properties.time]
  const magnitude = properties.magnitude ? fact.props[properties.magnitude] : undefined
  if (typeof lat !== 'number' || typeof lon !== 'number' || typeof time !== 'number') { return undefined }
  return { lat, lon, time, ...(typeof magnitude === 'number' ? { magnitude } : {}) }
}

/**
 * resolve
 *
 * @description Which entities of different inputs are one, for each type a resolver names. A service's answers come
 *              first: a counterpart it names is paired, and "none" leaves the entity alone. Association then pairs
 *              what the service was not asked about, lowest misfit first. Pure, given the facts and the answers.
 */

export const resolve = (byInput: ReadonlyMap<string, ReadonlyArray<EntityFact>>, resolvers: ReadonlyArray<Resolver>, answers: ReadonlyMap<string, Answer>): Resolution => {
  const groups = new Map<string, string[][]>(), matches = new Map<string, Match>()
  const paired = new Set<string>()
  const factsOf = (input: string, type: string): EntityFact[] => (byInput.get(input) ?? []).filter((fact) => fact.type === type)
  const pair = (type: string, a: EntityFact, b: EntityFact, match: Match): void => {
    groups.set(type, [...(groups.get(type) ?? []), [a.key, b.key]])
    matches.set(a.key, match)
    matches.set(b.key, match)
    paired.add(`${type}\u0000${a.key}`)
    paired.add(`${type}\u0000${b.key}`)
  }
  const isPaired = (fact: EntityFact): boolean => paired.has(`${fact.type}\u0000${fact.key}`)

  const services = resolvers.filter((r): r is ServiceResolver => r.kind === 'service')
  services.forEach((service) => {
    const targets = factsOf(service.to, service.type)
    factsOf(service.from, service.type).forEach((fact) => {
      const answer = answers.get(`${service.type}\u0000${fact.key}`)
      if (!answer?.key || isPaired(fact)) { return }
      const counterpart = targets.find((target) => !isPaired(target) && (service.matchOn ? String(target.props[service.matchOn] ?? '') === answer.key : target.key === answer.key))
      if (counterpart) { pair(service.type, fact, counterpart, { method: 'service', ...(answer.misfit !== undefined ? { misfit: answer.misfit } : {}) }) }
    })
  })

  resolvers.filter((r): r is AssociationResolver => r.kind === 'association').forEach((rule) => {
    const asked = (fact: EntityFact): boolean => services.some((s) => s.type === rule.type && s.from === rule.between[0] && answers.has(`${rule.type}\u0000${fact.key}`))
    const left = factsOf(rule.between[0], rule.type).filter((fact) => !isPaired(fact) && !asked(fact)).flatMap((fact) => { const at = located(fact, rule.properties); return at ? [{ fact, at }] : [] })
    const right = factsOf(rule.between[1], rule.type).filter((fact) => !isPaired(fact)).flatMap((fact) => { const at = located(fact, rule.properties); return at ? [{ fact, at }] : [] })
    associate(left.map((l) => l.at), right.map((r) => r.at), { ...EVENTID_DEFAULTS, ...rule.tolerances })
      .forEach(([i, j, misfit]) => pair(rule.type, left[i].fact, right[j].fact, { method: 'rule', misfit }))
  })

  return { groups, matches }
}

export const toAsk = (byInput: ReadonlyMap<string, ReadonlyArray<EntityFact>>, service: ServiceResolver, asked: ReadonlySet<string>): EntityFact[] =>
  (byInput.get(service.from) ?? []).filter((fact) => {
    if (fact.type !== service.type || asked.has(`${service.type}\u0000${fact.key}`)) { return false }
    if (!service.when) { return true }
    const value = fact.props[service.when.property]
    return typeof value === 'number' && value >= service.when.atLeast
  })
