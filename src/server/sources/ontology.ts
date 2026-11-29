import fs from 'fs'
import { Ontology, OntologySchema } from '../../contract'
import { logger } from '../platform/logger'

export const DEFAULT_ONTOLOGY_PATH: string = 'src/server/ontology.json'

// A missing file means no operator ontology; an invalid one is reported and ignored rather than stopping the server,
// as the sources file is.
export const loadOperatorOntology = (path: string = process.env.EVENTSGRAPH_ONTOLOGY_FILE || DEFAULT_ONTOLOGY_PATH): Ontology | undefined => {

  if (!fs.existsSync(path)) { return undefined }

  try {
    const result = OntologySchema.safeParse(JSON.parse(fs.readFileSync(path, 'utf8')))
    if (result.success) {
      logger.info({ path, version: result.data.version }, 'ontology: operator ontology loaded')
      return result.data
    }
    logger.error({ path, issues: result.error.issues.slice(0, 5) }, 'ontology: invalid operator ontology ignored')
  } catch (err) {
    logger.error({ path, err }, 'ontology: unreadable operator ontology ignored')
  }

  return undefined
}
