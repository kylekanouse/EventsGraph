import { TranslatedSourceConfig, TranslatedSourceConfigSchema } from '../config'
import { Ontology, OntologySchema } from '../../../contract'
import quakes from './quakes.json'
import ontology from './ontology.json'

// Sources Events Graph ships as configuration, checked once at load like an operator's.
export const builtinSources = (): TranslatedSourceConfig[] => [TranslatedSourceConfigSchema.parse(quakes)]

// What Events Graph declares about the types of the sources it ships, such as each type's identity slot. Curation's
// act, not the sources': it sits beneath the operator's ontology and patches only types a source names.
export const builtinOntology = (): Ontology => OntologySchema.parse(ontology)
