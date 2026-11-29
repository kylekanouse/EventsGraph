import ComposerWorker from './composer.worker?worker'
import { ComposerPort, createInlineComposerPort } from './composerPort'

export const createComposerWorker = (): ComposerPort => {
  if (typeof Worker === 'undefined') { return createInlineComposerPort() }
  return new ComposerWorker() as unknown as ComposerPort
}
