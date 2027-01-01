import { CONTRACT_VERSION, Manifest } from '../../contract'
import OracleRegistry from '../sources/OracleRegistry'
import { FeaturedContexts } from '../sources/featured'
import { Lessons } from '../lessons/repository'

const withManifests = (registry: OracleRegistry, oracles: Manifest[]) =>
  ({ contractVersion: CONTRACT_VERSION, oracles, withheld: registry.withheld(), ontology: registry.ontology(), assets: registry.assets() })

export const oraclesBody = async (registry: OracleRegistry) => withManifests(registry, await registry.manifests())

export const bootstrapBody = async (registry: OracleRegistry, featured: FeaturedContexts, lessons: Lessons) => {
  const oracles = await registry.manifests()
  return { ...withManifests(registry, oracles), featured: featured.served(oracles), lessons: lessons.served(oracles) }
}
