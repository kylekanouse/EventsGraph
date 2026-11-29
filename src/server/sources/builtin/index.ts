import { TranslatedSourceConfig, TranslatedSourceConfigSchema } from '../config'
import quakes from './quakes.json'

// Sources Events Graph ships as configuration, checked once at load like an operator's.
export const builtinSources = (): TranslatedSourceConfig[] => [TranslatedSourceConfigSchema.parse(quakes)]
