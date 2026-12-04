import fs from 'fs'
import { Ontology, OntologySchema } from '../../contract'
import { logger } from '../platform/logger'

export const DEFAULT_ONTOLOGY_PATH: string = 'src/server/ontology.json'

type Raw = Record<string, unknown>

const isObject = (value: unknown): value is Raw => typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * upgradeOntology
 *
 * @description An operator ontology written before contract 7, in its terms: a type's `encoding` is no longer read.
 *              A fixed number for repulsion or rest length becomes the type's `layout`; anything else it set, such
 *              as a colour, is dropped and named, so the operator knows what to move to an identity slot.
 */

export const upgradeOntology = (raw: unknown): { ontology: unknown, dropped: string[] } => {
  if (!isObject(raw)) { return { ontology: raw, dropped: [] } }
  const dropped: string[] = []
  const upgrade = (list: unknown, key: 'charge' | 'distance'): unknown => !Array.isArray(list) ? list : list.map((type) => {
    if (!isObject(type) || !isObject(type.encoding)) { return type }
    const { encoding, ...rest } = type
    const value = encoding[key]
    Object.keys(encoding).filter((channel) => !(channel === key && typeof value === 'number')).forEach((channel) => dropped.push(`${String(type.type)}.encoding.${channel}`))
    return typeof value === 'number' ? { ...rest, layout: { ...(isObject(rest.layout) ? rest.layout : {}), [key]: value } } : rest
  })
  return { ontology: { ...raw, entities: upgrade(raw.entities, 'charge'), relations: upgrade(raw.relations, 'distance') }, dropped }
}

const ontologyPath = (): string => process.env.EVENTSGRAPH_ONTOLOGY_FILE || DEFAULT_ONTOLOGY_PATH

// A missing file means no operator ontology.
export const readOperatorOntology = (path: string = ontologyPath()): { ok: true, ontology: Ontology | undefined } | { ok: false, reason: string } => {

  if (!fs.existsSync(path)) { return { ok: true, ontology: undefined } }

  try {
    const { ontology, dropped } = upgradeOntology(JSON.parse(fs.readFileSync(path, 'utf8')))
    if (dropped.length) { logger.warn({ path, dropped }, 'ontology: encoding on types is no longer read; identity slots and layout replace it') }
    const result = OntologySchema.safeParse(ontology)
    if (result.success) {
      logger.info({ path, version: result.data.version }, 'ontology: operator ontology loaded')
      return { ok: true, ontology: result.data }
    }
    logger.error({ path, issues: result.error.issues.slice(0, 5) }, 'ontology: invalid operator ontology')
    return { ok: false, reason: `${path} is invalid: ${result.error.issues.slice(0, 3).map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`).join('; ')}` }
  } catch (err) {
    logger.error({ path, err }, 'ontology: unreadable operator ontology')
    return { ok: false, reason: `${path} could not be read: ${(err as Error).message}` }
  }
}

// An invalid file is reported and ignored rather than stopping the server, as the sources file is.
export const loadOperatorOntology = (path: string = ontologyPath()): Ontology | undefined => {
  const read = readOperatorOntology(path)
  return read.ok ? read.ontology : undefined
}
