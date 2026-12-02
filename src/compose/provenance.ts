import { Provenance } from '../contract'
import type { MergedEntity } from './World'

/**
 * provenances
 *
 * @description Each merged entity's provenance: the sources that report it, by `sourcesOf` (by default the World's own
 *              source names), whether that is fewer than report its type, the properties they dispute, and whether it
 *              is a stub. Partial is relative to the type, so a type only one source knows is never partial.
 */

export const provenances = (entities: ReadonlyArray<MergedEntity>, sourcesOf: (entity: MergedEntity) => string[] = (entity) => entity.sources, disputedOf: (entity: MergedEntity) => string[] = (entity) => entity.conflicts.map((conflict) => conflict.property)): Map<string, Provenance> => {
  const own = new Map(entities.map((entity) => [entity.id, [...new Set(sourcesOf(entity))]]))
  const byType = new Map<string, Set<string>>()
  entities.forEach((entity) => {
    const all = byType.get(entity.type) ?? new Set<string>()
    own.get(entity.id)?.forEach((source) => all.add(source))
    byType.set(entity.type, all)
  })
  return new Map(entities.map((entity): [string, Provenance] => {
    const sources = own.get(entity.id) ?? []
    return [entity.id, { sources, partial: sources.length > 0 && sources.length < (byType.get(entity.type)?.size ?? 0), disputed: [...new Set(disputedOf(entity))], stub: entity.stub }]
  }))
}
