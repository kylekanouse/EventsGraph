import { FACETS, FieldDescriptor, FieldRef, Gap, IDENTITY_SLOTS, Manifest, Ontology, entityType, identitySlot, meaningOf } from '../contract'
import { implicitOntology } from './ontology'

const ENTITIES = ['node', 'link', 'activity'] as const

// As the viewer reads it: a field said by key alone carries no meaning, so its meaning is inferred.
const undescribed = (ref: FieldRef): string | undefined => typeof ref === 'string' ? ref : Object.keys(ref).length > 1 ? undefined : ref.key

// The fields that carry a role the viewer reads from one field only: health, magnitude, and a position that names a
// coordinate. Identifiers, groups and positions a view names by property may be many.
const byRole = (fields: ReadonlyArray<FieldDescriptor>): Map<string, string[]> => {
  const out = new Map<string, string[]>()
  fields.forEach((field) => {
    const role = meaningOf(field)
    if (role !== 'health' && role !== 'magnitude' && !(role === 'position' && field.coordinate)) { return }
    const key = role === 'position' ? `position ${field.coordinate}` : role
    out.set(key, [...(out.get(key) ?? []), field.key])
  })
  return out
}

const hasRole = (fields: ReadonlyArray<FieldDescriptor>, role: string, coordinate?: string): boolean =>
  fields.some((field) => meaningOf(field) === role && (coordinate === undefined || field.coordinate === coordinate))

/**
 * curationGaps
 *
 * @description What the ontology leaves open across the deployment: required facets a type cannot earn from its
 *              declared fields, with the contexts whose types could supply the missing role; roles several fields
 *              of a type share with no pairing; types one context shows in the same identity colour, with slots
 *              the operator could declare to tell them apart; and declared slots past the palette's size.
 */

export const curationGaps = (manifests: ReadonlyArray<Manifest>, ontology: Ontology): Gap[] => {
  const declaring = manifests.flatMap((manifest) => manifest.contexts.flatMap((context) => (implicitOntology(context).entities ?? [])
    .map((type) => ({ oracle: manifest.oracle.id, context: context.id, type: type.type, fields: entityType(ontology, type.type)?.properties ?? type.properties ?? [] }))))
  const missing = (ontology.entities ?? []).flatMap((type) => (type.facets?.require ?? []).flatMap((name): Gap[] => {
    const facet = FACETS.find((entry) => entry.facet === name)
    return (facet?.needs ?? []).flatMap((need): Gap[] => {
      if (!('role' in need) || hasRole(type.properties ?? [], need.role, need.coordinate)) { return [] }
      const role = need.coordinate ? `${need.role} (${need.coordinate})` : need.role
      const couldSupply = declaring.filter((other) => other.type !== type.type && hasRole(other.fields, need.role, need.coordinate)).map(({ oracle, context, type: supplier }) => ({ oracle, context, type: supplier }))
      return [{ kind: 'missing', of: 'ingredient', type: type.type, facet: name, role, couldSupply }]
    })
  }))
  const unpaired = (ontology.entities ?? []).flatMap((type) => [...byRole(type.properties ?? [])].flatMap(([role, properties]): Gap[] =>
    properties.length > 1 && !(type.facets?.pair && Object.keys(type.facets.pair).includes(role.split(' ')[0])) ? [{ kind: 'unpaired', of: 'role', type: type.type, role, properties }] : []))
  const declared = (type: string): number | undefined => entityType(ontology, type)?.identity
  const declaredElsewhere = (here: string[]): number[] => (ontology.entities ?? [])
    .filter((type) => type.identity !== undefined && !here.includes(type.type))
    .map((type) => identitySlot(type.type, IDENTITY_SLOTS, type.identity))
  const shared = manifests.flatMap((manifest) => manifest.contexts.flatMap((context): Gap[] => {
    const types = (implicitOntology(context).entities ?? []).map(({ type }) => type)
    const slots = new Map<number, string[]>()
    types.forEach((type) => {
      const slot = identitySlot(type, IDENTITY_SLOTS, declared(type))
      slots.set(slot, [...(slots.get(slot) ?? []), type])
    })
    const taken = new Set([...slots.keys(), ...declaredElsewhere(types)])
    const free = Array.from({ length: IDENTITY_SLOTS }, (_, i) => i + 1).filter((slot) => !taken.has(slot))
    const pool = [...free]
    return [...slots].filter(([, group]) => group.length > 1).sort(([a], [b]) => a - b).map(([slot, group]): Gap => {
      // A type whose slot the operator declared keeps it; among the rest, the first by name keeps the shared slot.
      const ordered = [...group].sort((a, b) => Number(declared(b) !== undefined) - Number(declared(a) !== undefined) || (a < b ? -1 : a > b ? 1 : 0))
      const proposal = ordered.slice(1).flatMap((type) => {
        const identity = pool.shift()
        return identity === undefined ? [] : [{ type, identity }]
      })
      return { kind: 'shared', of: 'identity', oracle: manifest.oracle.id, context: context.id, slot, types: group, free, proposal }
    })
  }))
  const wrapped = [...(ontology.entities ?? []), ...(ontology.relations ?? [])].flatMap((type): Gap[] =>
    type.identity !== undefined && type.identity > IDENTITY_SLOTS ? [{ kind: 'wrapped', of: 'identity', type: type.type, declared: type.identity, drawn: identitySlot(type.type, IDENTITY_SLOTS, type.identity) }] : [])
  return [...missing, ...unpaired, ...shared, ...wrapped]
}

/**
 * gapsOf
 *
 * @description What the served manifests leave the viewer to guess, for the operator to close: fields without a
 *              description, and activity kinds without an outcome. Read from the manifests as viewers receive them,
 *              so the operator's ontology and the field policy have already applied.
 */

export const gapsOf = (manifests: ReadonlyArray<Manifest>): Gap[] => manifests.flatMap((manifest) => manifest.contexts.flatMap((context): Gap[] => {
  const where = { oracle: manifest.oracle.id, context: context.id }
  return [
    ...ENTITIES.flatMap((entity) => (context.fields?.[entity] ?? []).flatMap((ref): Gap[] => {
      const property = undescribed(ref)
      return property ? [{ kind: 'inferred', of: 'field', ...where, entity, property }] : []
    })),
    ...(context.kinds?.activity ?? []).filter((kind) => !kind.outcome).map((kind): Gap => ({ kind: 'inferred', of: 'outcome', ...where, occurrence: kind.kind })),
  ]
}))
